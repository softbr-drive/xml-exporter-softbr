import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { dialog, shell } from 'electron'
import fs from 'node:fs/promises'
import path from 'node:path'
import { store, monthlyEnabledAnywhere } from '../lib/store.js'
import { checkLogo } from '../lib/softwareHousePackage.js'
import { monthlyWindow } from '../lib/monthlyWindow.js'
import { MONTHLY_SCHEDULE_VERSION, syncScheduledTask } from '../lib/scheduledTask.js'
import { isArchiveEnabledAnywhere } from '../lib/xmlArchive.js'

const TOTVS_PORTAL_URL = 'https://tec.totvshospitalidade.com/auth/login'

export function getDestinationFolder () {
  return store.get('destinationFolder')
}

export async function setDestinationFolder () {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) {
    return store.get('destinationFolder')
  }
  store.set('destinationFolder', result.filePaths[0])
  return result.filePaths[0]
}

// Dados da empresa (a licença ainda não tem origem — por ora CNPJ, nome fantasia e email).
// Licença: 90 dias a contar da instalação (informativo).
export const LICENSE_DAYS = 90
export function getLicense () {
  const installedAt = store.get('installedAt')
  if (!installedAt) return { installedAt: null, validUntil: null }
  const fim = new Date(installedAt)
  fim.setDate(fim.getDate() + LICENSE_DAYS)
  return { installedAt, validUntil: fim.toISOString(), days: LICENSE_DAYS }
}

export function getCompany () {
  return store.get('company')
}

export function setCompany (payload) {
  store.set('company', {
    cnpj: String(payload?.cnpj ?? ''),
    razaoSocial: String(payload?.razaoSocial ?? store.get('company')?.razaoSocial ?? ''),
    name: String(payload?.name ?? ''),
    // Recebe uma cópia do email de envio, junto com o contador.
    email: String(payload?.email ?? '').trim()
  })
  return store.get('company')
}

// Software House que fornece o sistema: recebe uma cópia do email de envio,
// e a logo aparece no cabeçalho do app.
export function getSoftwareHouse () {
  return store.get('softwareHouse')
}

// Avisos da importação do software-house.txt; somem quando a pessoa salva a tela.
export function getSoftwareHousePackageWarnings () {
  return store.get('softwareHousePackageWarnings')
}

// Desbloqueio da tela Software House pelo suporte (teclado de operador/senha,
// como no TOTVS Chef). O repositório é público: a senha NÃO fica no código,
// só o hash PBKDF2 (300 mil iterações) com sal. Liberado até fechar o app.
const SUPORTE_OPERADOR = '9999'
const SUPORTE_SALT = 'a91433767c0a54e3f117680207327ae4'
const SUPORTE_HASH = 'd1a23d0cb1a3e4d1928a18eee1a3aaa09eb6dc4b9976742ca637faa33f336082'
let softwareHouseUnlocked = false
let unlockFailures = 0

const pbkdf2 = promisify(crypto.pbkdf2)

export async function unlockSoftwareHouse ({ operador, senha } = {}) {
  // Freio contra tentativa e erro: depois de 5 erros, 3 s por tentativa.
  if (unlockFailures >= 5) await new Promise((resolve) => setTimeout(resolve, 3000))
  const hash = await pbkdf2(String(senha ?? ''), Buffer.from(SUPORTE_SALT, 'hex'), 300_000, 32, 'sha256')
  const ok = String(operador ?? '') === SUPORTE_OPERADOR &&
    crypto.timingSafeEqual(hash, Buffer.from(SUPORTE_HASH, 'hex'))
  if (!ok) {
    unlockFailures++
    return { ok: false, message: 'Operador ou senha inválidos.' }
  }
  unlockFailures = 0
  softwareHouseUnlocked = true
  return { ok: true }
}

export function isSoftwareHouseUnlocked () {
  return softwareHouseUnlocked
}

// Depois de preenchido o CNPJ, o cadastro fica bloqueado pro cliente: muda a
// própria Software House (pacote com o mesmo CNPJ, lib/store.js) ou o suporte
// pelo desbloqueio com operador e senha (unlockSoftwareHouse).
export function setSoftwareHouse (payload) {
  if (!softwareHouseUnlocked && String(store.get('softwareHouse')?.cnpj ?? '').trim()) {
    throw new Error('Os dados da Software House não podem ser alterados por aqui. Fale com a sua Software House.')
  }
  store.set('softwareHousePackageWarnings', [])
  const logo = String(payload?.logo ?? '')
  store.set('softwareHouse', {
    cnpj: String(payload?.cnpj ?? ''),
    name: String(payload?.name ?? '').trim(),
    // Telefone fixo ou WhatsApp, só dígitos (DDD + 8 ou 9).
    whatsapp: String(payload?.whatsapp ?? ''),
    email: String(payload?.email ?? '').trim(),
    logo: logo.startsWith('data:image/') ? logo : ''
  })
  return store.get('softwareHouse')
}

const LOGO_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}

// Só escolhe e lê o arquivo: quem grava é o "Salvar" da tela (setSoftwareHouse).
export async function chooseSoftwareHouseLogo () {
  const result = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'svg', 'webp'] }]
  })
  if (result.canceled || result.filePaths.length === 0) return { ok: false }

  const filePath = result.filePaths[0]
  const mime = LOGO_MIME_TYPES[path.extname(filePath).toLowerCase()]
  if (!mime) return { ok: false, message: 'Formato não suportado. Use PNG, JPG, SVG ou WebP.' }

  const data = await fs.readFile(filePath)
  // Mesmas regras do pacote da Software House (tamanho em KB e em pixels).
  const problema = checkLogo(data, mime)
  if (problema) return { ok: false, message: `A logo ${problema}.` }
  return { ok: true, logo: `data:${mime};base64,${data.toString('base64')}` }
}

async function fetchJson (url) {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

// Consulta o nome fantasia (ou a razão social, se não houver) pelo CNPJ.
// Feito no main process pra não esbarrar em CORS. Retorna '' se não achar.
// Minha Receita primeiro (a mesma base que a BrasilAPI usa por trás); a
// ReceitaWS fica de reserva porque no plano gratuito devolve 429 já a partir
// da 2ª consulta no mesmo minuto.
export async function lookupCnpj (cnpj) {
  const digits = String(cnpj ?? '').toUpperCase().replace(/[^A-Z\d]/g, '')
  if (digits.length !== 14) return ''

  const minhaReceita = await fetchJson(`https://minhareceita.org/${digits}`)
  const name = String(minhaReceita?.nome_fantasia || minhaReceita?.razao_social || '').trim()
  if (name) return name

  const receitaWs = await fetchJson(`https://receitaws.com.br/v1/cnpj/${digits}`)
  if (receitaWs?.status === 'ERROR') return ''
  return String(receitaWs?.fantasia || receitaWs?.nome || '').trim()
}

// Contato do contador, destino do envio do .zip de XML.
export function getAccountant () {
  return store.get('accountant')
}

export function setAccountant (payload) {
  store.set('accountant', {
    name: String(payload?.name ?? ''),
    cnpj: String(payload?.cnpj ?? ''),
    whatsapp: String(payload?.whatsapp ?? ''),
    email: String(payload?.email ?? ''),
    // Abrir sozinho nos primeiros dias do mês (tarefa agendada do Windows)
    // e, nessa abertura, enviar sem esperar o usuário revisar a validação.
    collectionDate: payload?.collectionDate === 'authorization' ? 'authorization' : 'emission',
    autoOpen: !!payload?.autoOpen,
    sendWithoutReview: !!payload?.sendWithoutReview
  })
  return store.get('accountant')
}

// Cria ou remove a tarefa agendada. Ela existe se o envio mensal (`autoOpen`)
// OU a coleta diária do acervo estiver ligada; o envio mensal continua
// dependendo só do `autoOpen` (ver ipc/monthly.js).
export async function syncAutoOpenTask () {
  const monthlyEnabled = !!store.get('accountant')?.autoOpen
  // Uma tarefa para todas as empresas.
  const enabled = monthlyEnabledAnywhere() || isArchiveEnabledAnywhere()
  if (monthlyEnabled) {
    const now = new Date()
    const since = store.get('monthlyScheduleSince')
    const current = monthlyWindow(now)
    const nextMonth = monthlyWindow(new Date(now.getFullYear(), now.getMonth() + 1, 1)).key
    const version = store.get('monthlyScheduleVersion')
    if (!since) {
      store.set('monthlyScheduleSince', version > 0 || now < current.deadline ? current.key : nextMonth)
    } else if (since === nextMonth && version > 0 && version < MONTHLY_SCHEDULE_VERSION &&
        !store.get('autoSendStartsNextMonth')) {
      store.set('monthlyScheduleSince', current.key)
    }
  }
  if (!monthlyEnabled) store.set({ monthlyScheduleSince: null, autoSendStartsNextMonth: false })
  const result = await syncScheduledTask(enabled)
  if (result.ok) store.set('monthlyScheduleVersion', MONTHLY_SCHEDULE_VERSION)
  return result
}

export function getSearchFolders () {
  return store.get('searchFolders')
}

export async function addSearchFolder () {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) {
    return store.get('searchFolders')
  }
  const folders = store.get('searchFolders')
  const chosen = result.filePaths[0]
  if (!folders.includes(chosen)) {
    store.set('searchFolders', [...folders, chosen])
  }
  return store.get('searchFolders')
}

export function removeSearchFolder (folderPath) {
  const folders = store.get('searchFolders').filter((f) => f !== folderPath)
  store.set('searchFolders', folders)
  return folders
}

// Pastas de NF-e avulsas: separado de `searchFolders` de propósito — essas
// não entram na busca em cascata de lacunas, só são varridas na hora do
// ZIP/log pra copiar direto o que tiver dentro do período escolhido.
export function getNfeCopyFolders () {
  return store.get('nfeCopyFolders')
}

export async function addNfeCopyFolder () {
  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) {
    return store.get('nfeCopyFolders')
  }
  const folders = store.get('nfeCopyFolders')
  const chosen = result.filePaths[0]
  if (!folders.includes(chosen)) {
    store.set('nfeCopyFolders', [...folders, chosen])
  }
  return store.get('nfeCopyFolders')
}

export function removeNfeCopyFolder (folderPath) {
  const folders = store.get('nfeCopyFolders').filter((f) => f !== folderPath)
  store.set('nfeCopyFolders', folders)
  return folders
}

// Abre a conversa de WhatsApp com a Software House (botão de suporte do
// cabeçalho). O número vem do cadastro salvo, não da tela.
export function openSupportWhatsapp () {
  const digits = String(store.get('softwareHouse')?.whatsapp ?? '').replace(/\D/g, '')
  if (digits.length < 10) return { ok: false, message: 'A Software House não tem WhatsApp cadastrado.' }
  shell.openExternal(`https://wa.me/55${digits}`)
  return { ok: true }
}

export function openPortal () {
  shell.openExternal(TOTVS_PORTAL_URL)
}

// Dashboard Gerencial: liberado por empresa. Liberar ou bloquear só com o
// login do suporte (mesma senha, guardada só como hash).
export function getDashboardAccess () {
  return !!store.get('dashboardGerencial')
}
export function setDashboardAccess (enabled) {
  if (!isSoftwareHouseUnlocked()) return { ok: false, message: 'Entre com o login do suporte para liberar o Dashboard Gerencial.' }
  store.set('dashboardGerencial', !!enabled)
  return { ok: true, enabled: !!enabled }
}
