import { app } from 'electron'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { lastExportStore } from '../lib/store.js'

const require = createRequire(import.meta.url)
const { autoUpdater } = require('electron-updater')
const CHECK_TIMEOUT_MS = 20_000
const CHECK_RETRY_DELAY_MS = 5_000
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000
const RETRY_MS = 30_000

let state = { phase: 'checking' }
let requiredVersion = lastExportStore.get('requiredUpdateVersion')
let running = false

export function getUpdateState () {
  return state
}

export function assertOperationReady () {
  if (state.phase !== 'ready') throw new Error('Aguarde a atualização do aplicativo.')
}

export function startUpdater (mainWindow, onReady) {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false

  const show = (phase, details = {}) => {
    state = { phase, ...details }
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('update:state', state)
  }

  const retry = (error) => {
    show('retrying', { version: requiredVersion, message: error?.message ?? String(error) })
    setTimeout(run, RETRY_MS)
  }

  const release = () => {
    show('ready')
    onReady()
  }

  // O downloader devolve o caminho do instalador somente após verificar o pacote.
  autoUpdater.on('error', () => {}) // erros de check/download chegam também pelas promises
  autoUpdater.on('download-progress', ({ percent }) => {
    if (state.phase === 'downloading') show('downloading', { version: requiredVersion, percent })
  })

  async function run () {
    if (running) return
    running = true
    let checkExpired = false
    let checkTimer
    let downloadTimer
    try {
      if (!app.isPackaged) {
        release()
        return
      }
      if (requiredVersion && autoUpdater.currentVersion.compare(requiredVersion) >= 0) {
        lastExportStore.set('requiredUpdateVersion', null)
        requiredVersion = null
      }
      show('checking', { version: requiredVersion })
      const result = await Promise.race([
        autoUpdater.checkForUpdates().catch(async () => {
          await delay(CHECK_RETRY_DELAY_MS)
          if (!checkExpired) return autoUpdater.checkForUpdates()
        }),
        new Promise((_, reject) => {
          checkTimer = setTimeout(() => {
            checkExpired = true
            reject(new Error('Tempo limite ao verificar atualizações.'))
          }, CHECK_TIMEOUT_MS)
        })
      ])
      clearTimeout(checkTimer)
      if (!result?.isUpdateAvailable) {
        if (requiredVersion) retry(new Error('A versão necessária está temporariamente indisponível.'))
        else release()
        return
      }

      requiredVersion = result.updateInfo.version
      lastExportStore.set('requiredUpdateVersion', requiredVersion)
      show('downloading', { version: requiredVersion })
      await Promise.race([
        autoUpdater.downloadUpdate(result.cancellationToken),
        new Promise((_, reject) => {
          downloadTimer = setTimeout(() => {
            result.cancellationToken?.cancel()
            reject(new Error('Tempo limite no download da atualização.'))
          }, DOWNLOAD_TIMEOUT_MS)
        })
      ])
      show('installing', { version: requiredVersion })
      const onInstallError = error => {
        clearTimeout(installTimer)
        retry(error)
      }
      const installTimer = setTimeout(() => {
        autoUpdater.removeListener('error', onInstallError)
        retry(new Error('O instalador não concluiu o início da atualização.'))
      }, RETRY_MS)
      autoUpdater.once('error', onInstallError)
      try {
        autoUpdater.quitAndInstall(true, true)
      } catch (error) {
        autoUpdater.removeListener('error', onInstallError)
        onInstallError(error)
      }
    } catch (error) {
      if (requiredVersion) retry(error)
      else release()
    } finally {
      clearTimeout(checkTimer)
      clearTimeout(downloadTimer)
      running = false
    }
  }

  void run()
}
