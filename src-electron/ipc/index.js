import { ipcMain, app, dialog, shell } from 'electron'
import * as connections from './connections.js'
import * as query from './query.js'
import * as exportIpc from './export.js'
import * as settings from './settings.js'
import * as updater from './updater.js'
import * as validation from './validation.js'
import * as monthly from './monthly.js'
import { migrateLegacyConfigIfEmpty, store } from '../lib/store.js'
import { AUTO_RUN_ARG, MONTHLY_SCHEDULE_VERSION } from '../lib/scheduledTask.js'
import { getArchiveFolder, getArchiveStatus, isArchiveEnabled, runDailyArchive, setArchiveFolder } from '../lib/xmlArchive.js'
import fs from 'node:fs'
import { detectCompanyFromXml } from '../lib/companyFromXml.js'

// Aberto pela tarefa agendada? Lido uma vez só pela tela de notas, pra a
// execução automática não repetir ao navegar de volta pra ela.
let pendingAutoRun = null

// Janela escondida (tentativa automática): mostra pra avisar o usuário.
function revealWindow (mainWindow) {
  if (!mainWindow.isVisible()) {
    mainWindow.maximize()
    mainWindow.show()
  }
  mainWindow.focus()
}

// Tentativa automática sem nada pra mostrar: termina a cópia do acervo e a
// atualização em andamento e fecha, sem o usuário ver nada.
async function quitQuietly () {
  await runDailyArchive().catch(console.error)
  await updater.waitForPendingUpdate().catch(() => {})
  app.quit()
}

export function registerIpcHandlers (mainWindow, invokedAt) {
  pendingAutoRun = process.argv.includes(AUTO_RUN_ARG) ? invokedAt : null
  // Rede de segurança: tentativa automática escondida que travou não fica
  // aberta pra sempre em segundo plano.
  if (pendingAutoRun) {
    setTimeout(() => { if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) app.quit() }, 60 * 60_000).unref?.()
  }
  migrateLegacyConfigIfEmpty()
  if ((store.get('accountant')?.autoOpen || isArchiveEnabled()) && store.get('monthlyScheduleVersion') !== MONTHLY_SCHEDULE_VERSION) {
    void settings.syncAutoOpenTask().then((result) => {
      if (!result.ok) console.warn(result.message)
    }).catch(console.error)
  }

  app.on('second-instance', (_event, argv, _directory, data) => {
    if (!argv.includes(AUTO_RUN_ARG)) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      revealWindow(mainWindow)
      return
    }
    const scheduledAt = data?.invokedAt ? new Date(data.invokedAt) : new Date()
    if (!monthly.hasScheduledWork(scheduledAt)) {
      updater.checkScheduledUpdates()
      void runDailyArchive().catch(console.error)
      return
    }
    pendingAutoRun = scheduledAt
    mainWindow.webContents.send('app:autoRunRequested')
  })

  ipcMain.handle('connections:list', () => connections.listConnections())
  ipcMain.handle('connections:save', (_e, payload) => connections.saveConnection(payload))
  ipcMain.handle('connections:delete', (_e, id) => connections.deleteConnection(id))
  ipcMain.handle('connections:test', (_e, payload) => connections.testConnectionPayload(payload))

  ipcMain.handle('query:run', (_e, payload) => query.run(payload))
  ipcMain.handle('query:getSql', () => query.getSql())
  ipcMain.handle('query:getDefaultSql', () => query.getDefaultSql())
  ipcMain.handle('query:setSql', (_e, sqlText) => query.setSql(sqlText))
  ipcMain.handle('query:resetSql', () => query.resetSql())

  ipcMain.handle('export:downloadOne', (_e, item) => exportIpc.downloadOne(item))
  ipcMain.handle('export:downloadZip', (e, items, period) =>
    exportIpc.downloadZip(items, period, (message) => e.sender.send('export:progress', message)))
  ipcMain.handle('export:sendZip', (e, items, period, emails, existingZip, automatic) =>
    exportIpc.sendZip(
      items,
      period,
      emails,
      (message) => e.sender.send('export:progress', message),
      (sent, total) => e.sender.send('export:uploadProgress', { sent, total }),
      existingZip,
      automatic === true
    ))
  ipcMain.handle('export:downloadReceiptPdf', (_e, payload) => exportIpc.downloadReceiptPdf(payload))
  ipcMain.handle('export:downloadReportCsv', (_e, payload) => exportIpc.downloadReportCsv(payload))
  ipcMain.handle('export:getLastSuccess', () => exportIpc.getLastSuccess())

  ipcMain.handle('settings:getDestinationFolder', () => settings.getDestinationFolder())
  ipcMain.handle('settings:setDestinationFolder', () => settings.setDestinationFolder())
  ipcMain.handle('settings:getCompany', () => settings.getCompany())
  ipcMain.handle('settings:setCompany', (_e, payload) => settings.setCompany(payload))
  ipcMain.handle('settings:getSoftwareHouse', () => settings.getSoftwareHouse())
  ipcMain.handle('settings:setSoftwareHouse', (_e, payload) => settings.setSoftwareHouse(payload))
  ipcMain.handle('settings:detectCompanyFromXml', () => detectCompanyFromXml())
  ipcMain.handle('settings:unlockSoftwareHouse', (_e, payload) => settings.unlockSoftwareHouse(payload))
  ipcMain.handle('settings:isSoftwareHouseUnlocked', () => settings.isSoftwareHouseUnlocked())
  ipcMain.handle('settings:getSoftwareHousePackageWarnings', () => settings.getSoftwareHousePackageWarnings())
  ipcMain.handle('settings:chooseSoftwareHouseLogo', () => settings.chooseSoftwareHouseLogo())
  ipcMain.handle('settings:lookupCnpj', (_e, cnpj) => settings.lookupCnpj(cnpj))
  ipcMain.handle('settings:getAccountant', () => settings.getAccountant())
  ipcMain.handle('settings:setAccountant', (_e, payload) => settings.setAccountant(payload))
  ipcMain.handle('settings:syncAutoOpenTask', () => settings.syncAutoOpenTask())
  ipcMain.handle('settings:getSearchFolders', () => settings.getSearchFolders())
  ipcMain.handle('settings:addSearchFolder', () => settings.addSearchFolder())
  ipcMain.handle('settings:removeSearchFolder', (_e, folderPath) => settings.removeSearchFolder(folderPath))
  ipcMain.handle('settings:getNfeCopyFolders', () => settings.getNfeCopyFolders())
  ipcMain.handle('settings:addNfeCopyFolder', () => settings.addNfeCopyFolder())
  ipcMain.handle('settings:removeNfeCopyFolder', (_e, folderPath) => settings.removeNfeCopyFolder(folderPath))
  ipcMain.handle('archive:status', () => getArchiveStatus())
  ipcMain.handle('archive:runNow', () => runDailyArchive({ force: true }))
  ipcMain.handle('archive:setEnabled', async (_e, enabled) => {
    store.set('appSettings', { ...store.get('appSettings'), dailyArchive: !!enabled })
    await settings.syncAutoOpenTask()
    return getArchiveStatus()
  })
  ipcMain.handle('archive:chooseFolder', async () => {
    const result = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
    if (!result.canceled && result.filePaths[0]) setArchiveFolder(result.filePaths[0])
    return getArchiveStatus()
  })
  ipcMain.handle('archive:openFolder', async () => {
    const folder = getArchiveFolder()
    fs.mkdirSync(folder, { recursive: true })
    return shell.openPath(folder)
  })
  ipcMain.handle('settings:openPortal', () => settings.openPortal())
  ipcMain.handle('settings:openSupportWhatsapp', () => settings.openSupportWhatsapp())

  validation.init(mainWindow)
  ipcMain.handle('validation:run', (_e, rows, period, sourceErrors, automatic) => validation.run(rows, period, sourceErrors, automatic))
  ipcMain.handle('validation:cancel', () => validation.cancel())

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('app:quit', () => app.quit())
  ipcMain.handle('app:waitForPendingUpdate', () => updater.waitForPendingUpdate())
  ipcMain.handle('app:consumeAutoRun', async () => {
    const scheduledAt = pendingAutoRun
    pendingAutoRun = null
    const result = await monthly.begin(scheduledAt)
    if (!mainWindow.isVisible() && !result?.period) {
      // Nada a tentar agora. Se houve alerta de envio atrasado, avisa (1x por dia).
      if (result?.alert && monthly.claimDailyWarning()) revealWindow(mainWindow)
      else void quitQuietly()
    }
    return result
  })
  ipcMain.handle('app:finishAutoRun', async (_e, sourceErrors) => {
    const alert = await monthly.finish(sourceErrors)
    if (!mainWindow.isVisible()) {
      const outcome = monthly.getLastOutcome()
      if (outcome?.errors) {
        // Falhou: avisa na primeira falha do dia; nas outras fecha quieto e
        // tenta de novo no próximo horário.
        if (monthly.claimDailyWarning()) revealWindow(mainWindow)
        else void quitQuietly()
      } else if (!outcome?.delivered) {
        // Validado mas esperando o usuário revisar e clicar em "Enviar".
        revealWindow(mainWindow)
      }
      // Entregue: a tela fecha sozinha (contagem do envio automático).
    }
    return alert
  })
  ipcMain.handle('app:checkForUpdates', () => updater.checkForUpdates())
  ipcMain.handle('app:installUpdate', () => updater.installUpdate())

  updater.initAutoUpdater(mainWindow)
}
