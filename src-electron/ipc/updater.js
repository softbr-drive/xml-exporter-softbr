import { app } from 'electron'
import { createRequire } from 'node:module'
import { lastExportStore, store, monthlyEnabledAnywhere } from '../lib/store.js'
import { isArchiveEnabledAnywhere } from '../lib/xmlArchive.js'

// electron-updater é CommonJS; require() evita problemas de interop ESM/CJS
// que o bundler do processo main do Electron introduz com imports.
const require = createRequire(import.meta.url)
const { autoUpdater } = require('electron-updater')

let wired = false
let pendingUpdate = null
const UPDATE_WAIT_MS = 5 * 60_000

function verifyUpdates () {
  const check = autoUpdater.checkForUpdates()
  const operation = check.then(result => result?.downloadPromise).catch(() => {})
  pendingUpdate = operation
  void operation.then(() => {
    if (pendingUpdate === operation) pendingUpdate = null
  })
  return check
}

export function initAutoUpdater (mainWindow) {
  if (wired) return
  wired = true

  // Atualização silenciosa: baixa sozinho em segundo plano e, quando o app
  // fecha (pelo usuário ou pelo fechamento automático da execução mensal),
  // o instalador NSIS roda sem janela (/S). Na próxima abertura já é a
  // versão nova. Instalação "para todos os usuários" ainda pede o UAC.
  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('update-available', (info) => {
    mainWindow?.webContents.send('update:available', info)
  })
  autoUpdater.on('download-progress', (progress) => {
    mainWindow?.webContents.send('update:download-progress', progress)
  })
  autoUpdater.on('update-downloaded', (info) => {
    mainWindow?.webContents.send('update:downloaded', info)
  })
  autoUpdater.on('error', (err) => {
    mainWindow?.webContents.send('update:error', err?.message ?? String(err))
  })

  if (mainWindow && app.isPackaged && store.get('appSettings')?.checkUpdatesOnStartup) {
    verifyUpdates().catch(() => {})
    // Com o app aberto o dia todo, procura de novo a cada 4 h (sem menu
    // "Verificar atualizações": tudo automático; o aviso de 10 s cuida do resto).
    setInterval(() => {
      if (!pendingUpdate) verifyUpdates().catch(() => {})
    }, 4 * 60 * 60_000).unref?.()
  }
}

export function checkScheduledUpdates () {
  // A tarefa agendada existe pelo envio mensal OU pela cópia diária do acervo.
  if (!app.isPackaged || !(monthlyEnabledAnywhere() || isArchiveEnabledAnywhere()) ||
      !store.get('appSettings')?.checkUpdatesOnStartup || pendingUpdate) return
  const today = new Date().toDateString()
  if (lastExportStore.get('lastScheduledUpdateCheck') === today) return
  lastExportStore.set('lastScheduledUpdateCheck', today)
  initAutoUpdater()
  verifyUpdates().catch(() => {})
}

export async function waitForPendingUpdate () {
  if (pendingUpdate) {
    let timer
    try {
      await Promise.race([
        pendingUpdate,
        new Promise(resolve => { timer = setTimeout(resolve, UPDATE_WAIT_MS) })
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

export async function checkForUpdates () {
  if (!app.isPackaged) {
    return { ok: false, message: 'Verificação de atualização só está disponível em builds empacotados.' }
  }
  await verifyUpdates()
  return { ok: true }
}

// "Instalar agora": fecha, instala sem janela e reabre o app já atualizado.
export function installUpdate () {
  autoUpdater.quitAndInstall(true, true)
}
