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
  // Horário de tentativa = o último horário agendado que já passou no dia.
  // Tolera a tarefa rodar atrasada (computador ligado depois do horário:
  // o Agendador roda o horário perdido assim que liga).
  const slotHour = MONTHLY_DAYS.includes(day) ? currentSlotHour(now) : null
  const slot = slotHour === null ? null : `${isoDay(now)}T${String(slotHour).padStart(2, '0')}:00`
  return { key, period, deadline, slot, lastSlot: !!slot && day === LAST_DAY && slotHour === LAST_HOUR }
}

function currentSlotHour (now) {
  const passed = MONTHLY_HOURS.filter((hour) => hour <= now.getHours())
  return passed.length ? passed.at(-1) : null
}

// Depois do prazo (dia 3, 20h) o envio continua sendo tentado até conseguir,
// no máximo uma vez por horário agendado (8h, 11h...). Antes das 8h conta
// como um horário "00:00" do dia (ex.: computador ligado de madrugada).
export function retrySlot (now) {
  const hour = currentSlotHour(now) ?? 0
  return `${isoDay(now)}T${String(hour).padStart(2, '0')}:00`
}

export function isoDayOf (date) {
  return isoDay(date)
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
