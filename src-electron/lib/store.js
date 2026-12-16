import Store from 'electron-store'
import { app } from 'electron'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { resolveElectronAssetsPath } from '#q-app/electron/main'
import { packageDirFor, readSoftwareHousePackage } from './softwareHousePackage.js'

const LEGACY_APP_NAMES = ['Gerador de Arquivos XML - SoftBR', 'XML Exporter SoftBR']
const SOFTBR_CNPJ = '06278621000118'
const SOFTBR_EMAIL = 'softbr@softbr.net'
const SOFTBR_LOGO_VERSION = 1
const SOFTBR_DEFAULTS = {
  cnpj: SOFTBR_CNPJ,
  name: 'SOFTBR INFORMATICA',
  whatsapp: '67996035700',
  email: SOFTBR_EMAIL
}
const userDataDir = app.getPath('userData')
const legacyConfigPaths = LEGACY_APP_NAMES.map((name) => path.join(path.dirname(userDataDir), name, 'config.json'))
// Verifica antes de instanciar as stores, pois elas criam os JSONs.
const temConfigAtual = fs.existsSync(path.join(userDataDir, 'config.json'))
const instalacaoNova = app.isPackaged && !temConfigAtual &&
  ![path.join(userDataDir, 'last-export.json'), ...legacyConfigPaths].some((file) => fs.existsSync(file))

const schema = {
  connections: {
    type: 'array',
    default: []
  },
  customSql: {
    type: ['string', 'null'],
    default: null
  },
  destinationFolder: {
    type: ['string', 'null'],
    default: null
  },
  searchFolders: {
    type: 'array',
    default: ['C:\\Custodia']
  },
  nfeCopyFolders: {
    type: 'array',
    default: []
  },
  company: {
    type: 'object',
    // razaoSocial e cnpj vêm do emitente dos XMLs (lib/companyFromXml.js).
    default: { cnpj: '', razaoSocial: '', name: '', email: '' }
  },
  softwareHouse: {
    type: 'object',
    default: { cnpj: '', name: '', whatsapp: '', email: '', logo: '' }
  },
  accountant: {
    type: 'object',
    default: { name: '', cnpj: '', whatsapp: '', email: '', autoOpen: true, sendWithoutReview: true }
  },
  uploadHistory: {
    type: 'array',
    default: []
  },
  appSettings: {
    type: 'object',
    default: { checkUpdatesOnStartup: true }
  },
  // Envio mensal automático (e sem revisão) passou a vir ligado por padrão;
  // instalações antigas são ligadas uma vez (ver abaixo).
  autoSendDefaultApplied: { type: 'boolean', default: false },
  autoSendDefaultV2: { type: 'boolean', default: false },
  // Início do envio segurado pro mês seguinte pela ativação padrão: a
  // migração antiga da tarefa (settings.syncAutoOpenTask) não o antecipa.
  autoSendStartsNextMonth: { type: 'boolean', default: false },
  monthlyScheduleVersion: { type: 'number', default: 0 },
  monthlyScheduleSince: { type: ['string', 'null'], default: null },
  softbrLogoVersion: { type: 'number', default: 0 },
  // Avisos ao importar o software-house.txt (campo inválido, logo grande...).
  softwareHousePackageWarnings: { type: 'array', default: [] },
  // Cópia diária do acervo (por empresa; ver lib/xmlArchive.js).
  archive: {
    type: 'object',
    default: { enabled: true, folder: null }
  },
  // Dashboard Gerencial liberado (por empresa) pelo login do suporte;
  // sem isso ele abre só como demonstração.
  dashboardGerencial: { type: 'boolean', default: false },
  // Multiempresa: as chaves de PROFILE_KEYS ficam em profiles.<id>.<chave>.
  profiles: { type: 'object', default: {} },
  activeProfileId: { type: ['string', 'null'], default: null },
  // Data da instalação (instalações anteriores: a primeira abertura nesta
  // versão). A licença vale 90 dias a partir dela.
  installedAt: { type: ['string', 'null'], default: null },
  schemaVersion: {
    type: 'number',
    default: 1
  }
}

const rawStore = new Store({ name: 'config', schema })

// ---------------------------------------------------------------------------
// Multiempresa. Cada empresa (perfil) tem as próprias conexões, SQL, pastas,
// contador, acervo, histórico e envio mensal; a Software House e as opções
// gerais do app são comuns. O resto do código continua usando
// store.get('connections') etc.: o `store` exportado abaixo entrega a chave da
// empresa da vez —
//   - a empresa ativa (a da tela), ou
//   - a de withProfile(id, fn), que vale para todo o código assíncrono dentro
//     de fn (cópia diária e envio mensal rodam empresa por empresa sem mexer
//     na empresa da tela).
const PROFILE_KEYS = new Set([
  'connections', 'customSql', 'destinationFolder', 'searchFolders', 'nfeCopyFolders',
  'company', 'accountant', 'uploadHistory', 'monthlyScheduleSince', 'autoSendStartsNextMonth',
  'archive', 'dashboardGerencial'
])
const LAST_EXPORT_PROFILE_KEYS = new Set([
  'monthlyClosings', 'lastAutoWarningOn', 'dailyArchive', 'lastSuccess', 'lastProblemsReport'
])
const profileContext = new AsyncLocalStorage()

export function newProfileId () {
  return `emp_${randomBytes(6).toString('hex')}`
}

export function listProfileIds () {
  return Object.keys(rawStore.get('profiles') ?? {})
}

export function getActiveProfileId () {
  return rawStore.get('activeProfileId')
}

export function setActiveProfileId (id) {
  if (!listProfileIds().includes(id)) throw new Error('Empresa não encontrada.')
  rawStore.set('activeProfileId', id)
}

export function currentProfileId () {
  return profileContext.getStore() ?? getActiveProfileId()
}

// Roda fn (e tudo o que ela aguardar) com as configurações da empresa `id`.
export function withProfile (id, fn) {
  return profileContext.run(id, fn)
}

// Alguma empresa satisfaz fn (síncrona)?
export function anyProfile (fn) {
  return listProfileIds().some((id) => withProfile(id, fn))
}

// Envio mensal automático ligado em alguma empresa.
export function monthlyEnabledAnywhere () {
  return anyProfile(() => !!store.get('accountant')?.autoOpen)
}

const clone = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)))

function scoped (raw, keys, defaults) {
  const profilePath = (key) => `profiles.${currentProfileId()}.${key}`
  return {
    get (key, fallback) {
      if (!keys.has(key)) return raw.get(key, fallback)
      const value = raw.get(profilePath(key))
      return value === undefined ? clone(defaults[key] ?? fallback) : value
    },
    set (key, value) {
      if (key !== null && typeof key === 'object') {
        for (const [k, v] of Object.entries(key)) this.set(k, v)
        return
      }
      if (keys.has(key)) raw.set(profilePath(key), value)
      else raw.set(key, value)
    },
    has (key) {
      return keys.has(key) ? raw.has(profilePath(key)) : raw.has(key)
    },
    delete (key) {
      if (keys.has(key)) raw.delete(profilePath(key))
      else raw.delete(key)
    },
    get path () { return raw.path },
    get store () { return raw.store }
  }
}

const STORE_DEFAULTS = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, v.default]))
export const store = scoped(rawStore, PROFILE_KEYS, STORE_DEFAULTS)

// Instalação de antes do multiempresa: tudo vira a 1ª empresa.
if (listProfileIds().length === 0) {
  const id = newProfileId()
  const perfil = {}
  for (const key of PROFILE_KEYS) {
    if (rawStore.has(key)) perfil[key] = rawStore.get(key)
  }
  // Cópia diária: antes ficava em appSettings (dailyArchive/archiveFolder).
  const app0 = rawStore.get('appSettings') ?? {}
  perfil.archive = { enabled: app0.dailyArchive !== false, folder: app0.archiveFolder ?? null }
  rawStore.set('profiles', { [id]: perfil })
  rawStore.set('activeProfileId', id)
}
if (!rawStore.get('installedAt')) rawStore.set('installedAt', new Date().toISOString())

if (!listProfileIds().includes(getActiveProfileId())) {
  rawStore.set('activeProfileId', listProfileIds()[0])
}

function lerLogoSoftbr () {
  try {
    const png = fs.readFileSync(resolveElectronAssetsPath('logo-softbr.png'))
    return `data:image/png;base64,${png.toString('base64')}`
  } catch (err) {
    console.warn('Não foi possível carregar a logo padrão da Software House:', err.message)
    return null
  }
}

if (!instalacaoNova && !temConfigAtual) {
  for (const file of legacyConfigPaths) {
    let cadastro
    try {
      cadastro = JSON.parse(fs.readFileSync(file, 'utf-8')).softwareHouse
    } catch {
      continue
    }
    if (!cadastro || typeof cadastro !== 'object' || Array.isArray(cadastro)) continue
    store.set('softwareHouse', { ...schema.softwareHouse.default, ...cadastro })
    break
  }
}

if (app.isPackaged) {
  const cadastro = store.get('softwareHouse')
  const preenchido = (value) => String(value ?? '').trim() !== ''
  const cnpj = String(cadastro.cnpj ?? '').replace(/[./\s-]/g, '')
  const email = String(cadastro.email ?? '').trim().toLowerCase()
  const vazio = Object.keys(schema.softwareHouse.default).every((field) => !preenchido(cadastro[field]))
  // Pacote da revenda (software-house.txt ao lado do instalador). Com o
  // cadastro vazio, substitui os dados padrão da Softbr. Com o cadastro já
  // preenchido, só vale se for da MESMA Software House (mesmo CNPJ): é assim
  // que ela atualiza os próprios dados, já que a tela não é editável pelo
  // cliente; pacote de outra revenda é ignorado.
  const pacote = readSoftwareHousePackage(packageDirFor(process.execPath))
  if (pacote && vazio) {
    store.set('softwareHouse', pacote.softwareHouse)
    store.set('softwareHousePackageWarnings', pacote.warnings)
    for (const aviso of pacote.warnings) console.warn('Pacote da Software House:', aviso)
  } else if (pacote && cnpj && pacote.softwareHouse.cnpj === cnpj) {
    // Só os campos válidos do arquivo; o que veio vazio/inválido fica como está.
    const atualizado = { ...cadastro }
    for (const [campo, valor] of Object.entries(pacote.softwareHouse)) {
      if (preenchido(valor)) atualizado[campo] = valor
    }
    store.set('softwareHouse', atualizado)
  } else if (vazio) {
    const logo = lerLogoSoftbr()
    store.set('softwareHouse', { ...SOFTBR_DEFAULTS, logo: logo ?? '' })
    if (logo) store.set('softbrLogoVersion', SOFTBR_LOGO_VERSION)
  } else if (!instalacaoNova && store.get('softbrLogoVersion') < SOFTBR_LOGO_VERSION &&
      cnpj === SOFTBR_CNPJ && email === SOFTBR_EMAIL && !preenchido(cadastro.logo)) {
    const logo = lerLogoSoftbr()
    if (logo) {
      store.set({
        softwareHouse: { ...cadastro, logo },
        softbrLogoVersion: SOFTBR_LOGO_VERSION
      })
    }
  }
}

// Envio automático ligado por padrão: liga uma vez nas instalações que já
// existiam (quem desligar depois, pelo menu Contador, continua desligado).
// Quem estava com o envio desligado começa a enviar só a partir do próximo
// fechamento: nada de mandar ao contador um mês antigo logo na atualização.
// (V2: corrige quem instalou o primeiro build de teste, que já tinha ligado
// o envio sem segurar o início pro mês seguinte.)
if (!store.get('autoSendDefaultV2')) {
  const accountant = store.get('accountant')
  const jaEstavaLigado = accountant?.autoOpen && !store.get('autoSendDefaultApplied')
  if (!jaEstavaLigado) {
    const now = new Date()
    const proximoMes = new Date(now.getFullYear(), now.getMonth() + 1, 1)
    store.set('monthlyScheduleSince', `${proximoMes.getFullYear()}-${String(proximoMes.getMonth() + 1).padStart(2, '0')}`)
    store.set('autoSendStartsNextMonth', true)
  }
  store.set('accountant', { ...accountant, autoOpen: true, sendWithoutReview: true })
  store.set({ autoSendDefaultApplied: true, autoSendDefaultV2: true })
}

// Último envio bem-sucedido pra contabilidade, num arquivo à parte
// (last-export.json, ao lado do config.json): sobrevive a limpar/resetar as
// configurações e é fácil de ler de fora (suporte, script de verificação).
const lastExportSchema = {
    monthlyClosings: { type: 'object', default: {} },
    // Dia (AAAA-MM-DD) do último aviso na tela de envio automático com falha.
    lastAutoWarningOn: { type: ['string', 'null'], default: null },
    // Situação da cópia diária do acervo (lib/xmlArchive.js).
    dailyArchive: { type: ['object', 'null'], default: null },
    // Atualização obrigatória (ipc/updater.js): versão exigida e execução
    // agendada que espera o app reiniciar atualizado.
    requiredUpdateVersion: { type: ['string', 'null'], default: null },
    pendingScheduledRun: { type: ['string', 'null'], default: null },
    lastSuccess: { type: ['object', 'null'], default: null },
    // Último relatório de problemas mandado por email (ver sendProblemsReport
    // em ipc/export.js), pra não repetir o mesmo email a cada validação.
    lastProblemsReport: { type: ['object', 'null'], default: null },
    profiles: { type: 'object', default: {} }
}
const rawLastExportStore = new Store({ name: 'last-export', schema: lastExportSchema })
export const lastExportStore = scoped(rawLastExportStore, LAST_EXPORT_PROFILE_KEYS,
  Object.fromEntries(Object.entries(lastExportSchema).map(([k, v]) => [k, v.default])))

// last-export.json de antes do multiempresa: o histórico vira da 1ª empresa
// (a que recebeu a configuração antiga acima).
if (Object.keys(rawLastExportStore.get('profiles') ?? {}).length === 0) {
  const primeira = listProfileIds()[0]
  const historico = {}
  for (const key of LAST_EXPORT_PROFILE_KEYS) {
    if (rawLastExportStore.has(key)) historico[key] = rawLastExportStore.get(key)
  }
  rawLastExportStore.set('profiles', { [primeira]: historico })
}

// Empresas (perfis) para a tela de escolha.
export function listProfiles () {
  return listProfileIds().map((id) => withProfile(id, () => ({
    id,
    company: store.get('company'),
    connections: store.get('connections').length,
    accountant: store.get('accountant')
  })))
}

// Nova empresa: configurações vazias (padrões), e o envio mensal automático
// só a partir do próximo fechamento (nada de mandar um mês antigo).
export function createProfile (initial = {}) {
  const id = newProfileId()
  const now = new Date()
  const proximoMes = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  rawStore.set(`profiles.${id}`, {
    monthlyScheduleSince: `${proximoMes.getFullYear()}-${String(proximoMes.getMonth() + 1).padStart(2, '0')}`,
    autoSendStartsNextMonth: true,
    ...initial
  })
  rawLastExportStore.set(`profiles.${id}`, {})
  return id
}

export function deleteProfile (id) {
  const ids = listProfileIds()
  if (!ids.includes(id)) return
  if (ids.length === 1) throw new Error('Não é possível excluir a única empresa.')
  const profiles = { ...rawStore.get('profiles') }
  delete profiles[id]
  rawStore.set('profiles', profiles)
  const historicos = { ...rawLastExportStore.get('profiles') }
  delete historicos[id]
  rawLastExportStore.set('profiles', historicos)
  if (getActiveProfileId() === id) rawStore.set('activeProfileId', listProfileIds()[0])
}

// Nomes que o app já teve como productName ao longo do histórico. Até essa
// correção, electron-main.js importava o módulo que constrói esse Store de
// forma ESTÁTICA, e um import estático roda o código de todo o módulo
// importado (em cadeia, inclusive este arquivo) ANTES de qualquer código
// do próprio electron-main.js — inclusive antes de `app.setName(...)`, que
// é quem deveria fixar o nome usado aqui. Resultado: a cada vez que o
// productName mudava, o electron-store resolvia um userData diferente
// (baseado no nome padrão do Electron, não no fixo) e as conexões salvas
// "sumiam" — estavam só numa pasta antiga, nunca foram apagadas de verdade.
// Isso já causou perda de configuração (conexões DOCCX01/DOCCX02 e pastas
// de busca) numa instalação real. Se a store atual estiver vazia logo na
// inicialização, tenta recuperar automaticamente de uma pasta antiga antes
// de aceitar que é mesmo uma instalação nova.
export function migrateLegacyConfigIfEmpty () {
  if (store.get('connections').length > 0) return

  const appDataDir = path.dirname(app.getPath('userData'))

  for (const legacyName of LEGACY_APP_NAMES) {
    const legacyConfigPath = path.join(appDataDir, legacyName, 'config.json')
    let legacy
    try {
      legacy = JSON.parse(fs.readFileSync(legacyConfigPath, 'utf-8'))
    } catch {
      continue // pasta não existe nessa máquina, ou config.json ilegível — tenta a próxima
    }

    if (!Array.isArray(legacy.connections) || legacy.connections.length === 0) continue

    store.set('connections', legacy.connections)
    if (legacy.customSql) store.set('customSql', legacy.customSql)
    if (legacy.destinationFolder) store.set('destinationFolder', legacy.destinationFolder)
    if (Array.isArray(legacy.searchFolders) && legacy.searchFolders.length > 0) {
      store.set('searchFolders', legacy.searchFolders)
    }

    console.log(`Configuração recuperada automaticamente de uma instalação antiga ("${legacyName}").`)
    return
  }
}
