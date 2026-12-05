import { store, lastExportStore } from '../lib/store.js'
import { hasSuccessfulMonthlyDelivery, monthlyWindow, recoveryExpired, recoveryWindow } from '../lib/monthlyWindow.js'
import { sendProblemsReport } from './export.js'

let active = null
let checking = false

function getClosing (key) {
  return lastExportStore.get('monthlyClosings')[key] ?? { attempts: {} }
}

function saveClosing (key, closing) {
  lastExportStore.set('monthlyClosings', { ...lastExportStore.get('monthlyClosings'), [key]: closing })
}

function alreadyDelivered (period) {
  return hasSuccessfulMonthlyDelivery(period, store.get('company')?.cnpj, [
    lastExportStore.get('lastSuccess'),
    ...store.get('uploadHistory')
  ])
}

function completed (window, closing) {
  return alreadyDelivered(window.period) || (closing.finished &&
    (closing.deliveryVerified || !store.get('accountant')?.sendWithoutReview))
}

function overdueWindows (now, since) {
  if (!since) return []
  const current = monthlyWindow(now)
  const previous = monthlyWindow(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const older = Object.keys(lastExportStore.get('monthlyClosings'))
    .filter((key) => key >= since && key < previous.key)
    .map((key) => monthlyWindow(new Date(key + '-01T00:00:00')))
  return [...older, previous, current].filter((window) => {
    const closing = getClosing(window.key)
    return window.key >= since && now >= window.deadline && !closing.alerted && !completed(window, closing)
  })
}

function pendingAttempt (now, scheduledAt, since) {
  const current = monthlyWindow(now)
  const scheduled = monthlyWindow(scheduledAt ?? now)
  const scheduledClosing = getClosing(scheduled.key)
  if (scheduledAt && scheduled.key === current.key && now < current.deadline &&
      scheduled.slot && (!since || scheduled.key >= since) &&
      !scheduledClosing.alerted && !Object.hasOwn(scheduledClosing.attempts, scheduled.slot) &&
      !completed(scheduled, scheduledClosing)) return scheduled

  const closing = getClosing(current.key)
  if ((since && current.key < since) || now < current.deadline || completed(current, closing) ||
      recoveryExpired(now, closing.recoveryStartedOn)) return null
  const recovery = recoveryWindow(closing.recoveryStartedOn && scheduledAt ? scheduledAt : now, closing.recoveryStartedOn)
  if (!recovery || Object.hasOwn(closing.attempts, recovery.slot)) return null
  return { ...current, ...recovery }
}

export function hasScheduledWork (now) {
  if (!store.get('accountant')?.autoOpen) return false
  const since = store.get('monthlyScheduleSince')
  return !!pendingAttempt(now, now, since) || overdueWindows(now, since).length > 0
}

async function notifyFailure (window, closing) {
  const attempts = Object.entries(closing.attempts)
  const errors = attempts.flatMap(([slot, problems]) =>
    (problems?.length ? problems : ['Execução interrompida antes de concluir.']).map((problem) => `${slot}: ${problem}`))
  if (!errors.length) errors.push('Nenhuma tentativa foi registrada nos horários previstos.')
  const result = await sendProblemsReport({}, window.period, ['Fechamento mensal não concluído.', ...errors])
  if (result?.sent || result?.skipped) saveClosing(window.key, { ...closing, alerted: true })
  return result
}

export async function begin (scheduledAt) {
  if (checking || active || !store.get('accountant')?.autoOpen) return null
  checking = true
  try {
    const now = new Date()
    const since = store.get('monthlyScheduleSince')
    let alert
    for (const candidate of overdueWindows(now, since)) {
      alert = await notifyFailure(candidate, getClosing(candidate.key))
    }
    const window = pendingAttempt(now, scheduledAt, since)
    if (!window) return alert ? { alert } : null
    const closing = getClosing(window.key)
    saveClosing(window.key, {
      ...closing,
      ...(window.startedOn ? { recoveryStartedOn: window.startedOn } : {}),
      attempts: { ...closing.attempts, [window.slot]: null }
    })
    active = window
    return { period: window.period, alert }
  } finally {
    checking = false
  }
}

export async function finish (sourceErrors = []) {
  if (!active) return null
  const window = active
  try {
    const closing = getClosing(window.key)
    const updated = {
      ...closing,
      finished: !sourceErrors.length,
      deliveryVerified: alreadyDelivered(window.period),
      attempts: { ...closing.attempts, [window.slot]: sourceErrors.map(String) }
    }
    saveClosing(window.key, updated)
    if (sourceErrors.length && !window.startedOn && (window.lastSlot || new Date() >= window.deadline)) {
      return await notifyFailure(window, updated)
    }
    return null
  } finally {
    active = null
  }
}
