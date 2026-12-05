export const MONTHLY_HOURS = [8, 11, 14, 17, 20]
export const MONTHLY_DAYS = [1, 2, 3]
const LAST_DAY = MONTHLY_DAYS.at(-1)
const LAST_HOUR = MONTHLY_HOURS.at(-1)
const LAST_RECOVERY_DAY = 20

function isoDay (date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
}

export function hasSuccessfulMonthlyDelivery (period, companyCnpj, entries) {
  const normalizarCnpj = (value) => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const cnpj = normalizarCnpj(companyCnpj)
  if (!cnpj) return false

  return entries.some((entry) => {
    if (entry?.emailSent !== true || entry.period?.dataInicial !== period.dataInicial ||
        entry.period?.dataFinal !== period.dataFinal) return false

    // Envios antigos só tinham o CNPJ no primeiro segmento da chave.
    const empresaEnvio = entry.cnpj ?? entry.key?.split('/')[0]
    const dataEnvio = new Date(entry.uploadedAt)
    return normalizarCnpj(empresaEnvio) === cnpj &&
      Number.isFinite(dataEnvio.getTime()) && isoDay(dataEnvio) > period.dataFinal
  })
}

export function monthlyWindow (now) {
  const year = now.getFullYear()
  const month = now.getMonth()
  const first = new Date(year, month, 1)
  const previousStart = new Date(year, month - 1, 1)
  const previousEnd = new Date(year, month, 0)
  const period = { dataInicial: isoDay(previousStart), dataFinal: isoDay(previousEnd) }
  const deadline = new Date(year, month, LAST_DAY, LAST_HOUR, 1)
  const key = isoDay(first).slice(0, 7)
  const day = now.getDate()
  const hour = now.getHours()
  const slot = MONTHLY_DAYS.includes(day) && MONTHLY_HOURS.includes(hour) &&
    now.getMinutes() === 0 ? `${isoDay(now)}T${String(hour).padStart(2, '0')}:00` : null
  return { key, period, deadline, slot, lastSlot: !!slot && day === LAST_DAY && hour === LAST_HOUR }
}

export function recoveryWindow (now, startedOn) {
  if (now.getDate() <= LAST_DAY || now.getDate() > LAST_RECOVERY_DAY) return null
  const today = isoDay(now)
  const hour = now.getHours()
  const stamp = `${today}T${String(hour).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  if (!startedOn) return { startedOn: today, slot: stamp }

  const end = recoveryEnd(startedOn)
  if (today < startedOn || now >= end) return null

  if (!MONTHLY_HOURS.includes(hour) || now.getMinutes() !== 0) return null
  return { startedOn, slot: stamp }
}

export function recoveryExpired (now, startedOn) {
  return !!startedOn && now >= recoveryEnd(startedOn)
}

function recoveryEnd (startedOn) {
  const end = new Date(`${startedOn}T00:00:00`)
  end.setDate(Math.min(end.getDate() + 3, LAST_RECOVERY_DAY + 1))
  return end
}
