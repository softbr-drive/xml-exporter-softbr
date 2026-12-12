import { store, lastExportStore } from '../lib/store.js'
import { hasSuccessfulMonthlyDelivery, isoDayOf, monthlyWindow, retrySlot } from '../lib/monthlyWindow.js'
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
  // Sem o mês de início gravado (tarefa ainda não sincronizada), não tenta:
  // evita enviar um mês antigo na primeira abertura depois da atualização.
  if (!since) return null
  const current = monthlyWindow(now)
  const scheduled = monthlyWindow(scheduledAt ?? now)
  const scheduledClosing = getClosing(scheduled.key)
  if (scheduledAt && scheduled.key === current.key && now < current.deadline &&
      scheduled.slot && (!since || scheduled.key >= since) &&
      !scheduledClosing.alerted && !Object.hasOwn(scheduledClosing.attempts, scheduled.slot) &&
      !completed(scheduled, scheduledClosing)) return scheduled

  // Passou do prazo sem entregar: continua tentando até o fim do mês, uma
  // vez por horário agendado (ver retrySlot), até conseguir.
  const closing = getClosing(current.key)
  if ((since && current.key < since) || now < current.deadline || completed(current, closing)) return null
  const slot = retrySlot(scheduledAt ?? now)
  if (Object.hasOwn(closing.attempts, slot)) return null
  return { ...current, slot, retry: true }
}

// Aviso na tela no máximo uma vez por dia: as tentativas automáticas rodam
// sem janela, e só a primeira falha do dia abre o app pra avisar o usuário.
export function claimDailyWarning (now = new Date()) {
  const today = isoDayOf(now)
  if (lastExportStore.get('lastAutoWarningOn') === today) return false
  lastExportStore.set('lastAutoWarningOn', today)
  return true
}

let lastOutcome = null
// Resultado da última execução automática ({ errors, delivered }).
export function getLastOutcome () {
  return lastOutcome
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
    lastOutcome = { errors: sourceErrors.length, delivered: updated.deliveryVerified }
    // Email de falha pra Software House uma vez só (as novas tentativas seguem).
    if (sourceErrors.length && !updated.alerted && (window.lastSlot || new Date() >= window.deadline)) {
      return await notifyFailure(window, updated)
    }
    return null
  } finally {
    active = null
  }
}
