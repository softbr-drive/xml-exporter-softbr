import { ipcMain, app } from 'electron'
import * as connections from './connections.js'
import * as query from './query.js'
import * as exportIpc from './export.js'
import * as settings from './settings.js'
import * as updater from './updater.js'
import * as validation from './validation.js'
import * as monthly from './monthly.js'
import { lastExportStore, migrateLegacyConfigIfEmpty, store } from '../lib/store.js'
import { AUTO_RUN_ARG, MONTHLY_SCHEDULE_VERSION } from '../lib/scheduledTask.js'

// Aberto pela tarefa agendada? Lido uma vez só pela tela de notas, pra a
// execução automática não repetir ao navegar de volta pra ela.
let pendingAutoRun = null

export function registerIpcHandlers (mainWindow, invokedAt) {
  const savedRun = lastExportStore.get('pendingScheduledRun')
  pendingAutoRun = savedRun ? new Date(savedRun) : null
  if (!Number.isFinite(pendingAutoRun?.getTime())) pendingAutoRun = null
  let scheduledOnly = !!pendingAutoRun || process.argv.includes(AUTO_RUN_ARG)
  function queueScheduledRun (date) {
    pendingAutoRun ??= date
    lastExportStore.set('pendingScheduledRun', pendingAutoRun.toISOString())
  }
  if (process.argv.includes(AUTO_RUN_ARG)) queueScheduledRun(invokedAt)

  app.on('second-instance', (_event, argv, _directory, data) => {
    if (!argv.includes(AUTO_RUN_ARG)) {
      scheduledOnly = false
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
      return
    }
    const scheduledAt = data?.invokedAt ? new Date(data.invokedAt) : new Date()
    if (!Number.isFinite(scheduledAt.getTime())) return
    if (updater.getUpdateState().phase !== 'ready') {
      queueScheduledRun(scheduledAt)
      return
    }
    if (!monthly.hasScheduledWork(scheduledAt)) return
    queueScheduledRun(scheduledAt)
    mainWindow.webContents.send('app:autoRunRequested')
  })

  ipcMain.handle('connections:list', () => connections.listConnections())
  ipcMain.handle('connections:save', (_e, payload) => connections.saveConnection(payload))
  ipcMain.handle('connections:delete', (_e, id) => connections.deleteConnection(id))
  ipcMain.handle('connections:test', (_e, payload) => connections.testConnectionPayload(payload))

  ipcMain.handle('query:run', (_e, payload) => {
    updater.assertOperationReady()
    return query.run(payload)
  })
  ipcMain.handle('query:getSql', () => query.getSql())
  ipcMain.handle('query:getDefaultSql', () => query.getDefaultSql())
  ipcMain.handle('query:setSql', (_e, sqlText) => query.setSql(sqlText))
  ipcMain.handle('query:resetSql', () => query.resetSql())

  ipcMain.handle('export:downloadOne', (_e, item) => {
    updater.assertOperationReady()
    return exportIpc.downloadOne(item)
  })
  ipcMain.handle('export:downloadZip', (e, items, period) => {
    updater.assertOperationReady()
    return exportIpc.downloadZip(items, period, (message) => e.sender.send('export:progress', message))
  })
  ipcMain.handle('export:sendZip', (e, items, period, emails, existingZip, automatic) => {
    updater.assertOperationReady()
    return exportIpc.sendZip(
      items,
      period,
      emails,
      (message) => e.sender.send('export:progress', message),
      (sent, total) => e.sender.send('export:uploadProgress', { sent, total }),
      existingZip,
      automatic === true
    )
  })
  ipcMain.handle('export:downloadReceiptPdf', (_e, payload) => exportIpc.downloadReceiptPdf(payload))
  ipcMain.handle('export:downloadReportCsv', (_e, payload) => exportIpc.downloadReportCsv(payload))
  ipcMain.handle('export:getLastSuccess', () => exportIpc.getLastSuccess())

  ipcMain.handle('settings:getDestinationFolder', () => settings.getDestinationFolder())
  ipcMain.handle('settings:setDestinationFolder', () => settings.setDestinationFolder())
  ipcMain.handle('settings:getCompany', () => settings.getCompany())
  ipcMain.handle('settings:setCompany', (_e, payload) => settings.setCompany(payload))
  ipcMain.handle('settings:getSoftwareHouse', () => settings.getSoftwareHouse())
  ipcMain.handle('settings:setSoftwareHouse', (_e, payload) => settings.setSoftwareHouse(payload))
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
  ipcMain.handle('settings:openPortal', () => settings.openPortal())

  validation.init(mainWindow)
  ipcMain.handle('validation:run', (_e, rows, period, sourceErrors, automatic) => {
    updater.assertOperationReady()
    return validation.run(rows, period, sourceErrors, automatic)
  })
  ipcMain.handle('validation:cancel', () => validation.cancel())

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('app:quit', () => app.quit())
  ipcMain.handle('app:getUpdateState', () => updater.getUpdateState())
  ipcMain.handle('app:consumeAutoRun', async () => {
    if (updater.getUpdateState().phase !== 'ready') return null
    const scheduledAt = pendingAutoRun
    pendingAutoRun = null
    try {
      return await monthly.begin(scheduledAt)
    } finally {
      if (scheduledAt && !pendingAutoRun) lastExportStore.set('pendingScheduledRun', null)
    }
  })
  ipcMain.handle('app:finishAutoRun', (_e, sourceErrors) => monthly.finish(sourceErrors))
  updater.startUpdater(mainWindow, () => {
    migrateLegacyConfigIfEmpty()
    if (store.get('accountant')?.autoOpen && store.get('monthlyScheduleVersion') !== MONTHLY_SCHEDULE_VERSION) {
      void settings.syncAutoOpenTask().then((result) => {
        if (!result.ok) console.warn(result.message)
      }).catch(console.error)
    }
    if (scheduledOnly && pendingAutoRun && !monthly.hasScheduledWork(pendingAutoRun) &&
        !monthly.hasScheduledWork(new Date())) {
      lastExportStore.set('pendingScheduledRun', null)
      app.quit()
    }
  })
}
