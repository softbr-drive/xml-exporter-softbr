import { ipcMain, app, dialog, shell } from 'electron'
import { runBnf } from '../lib/bnf.js'
import * as connections from './connections.js'
import * as query from './query.js'
import * as exportIpc from './export.js'
import * as settings from './settings.js'
import * as updater from './updater.js'
import * as validation from './validation.js'
import * as monthly from './monthly.js'
import { lastExportStore, migrateLegacyConfigIfEmpty, store, monthlyEnabledAnywhere, listProfiles, createProfile, deleteProfile, getActiveProfileId, setActiveProfileId, listProfileIds, withProfile } from '../lib/store.js'
import { AUTO_RUN_ARG, MONTHLY_SCHEDULE_VERSION } from '../lib/scheduledTask.js'
import { getArchiveFolder, getArchiveStatus, isArchiveEnabledAnywhere, runDailyArchive, setArchiveEnabled, setArchiveFolder } from '../lib/xmlArchive.js'
import fs from 'node:fs'
import { detectCompanyFromXml } from '../lib/companyFromXml.js'

// Aberto pela tarefa agendada? Lido uma vez só pela tela de notas, pra a
// execução automática não repetir ao navegar de volta pra ela.
let pendingAutoRun = null
// Multiempresa: execução automática escondida processa uma empresa por vez
// (troca a empresa ativa e recarrega a janela, ainda escondida).
let autoRunScheduledAt = null
const processedProfiles = []
let mainWindowRef = null
// O usuário já escolheu a empresa nesta sessão (não pergunta de novo).
let profileChosen = false

function continueWithNextProfile () {
  if (!mainWindowRef || mainWindowRef.isVisible() || !autoRunScheduledAt) return false
  const next = monthly.profileWithWork(new Date(), autoRunScheduledAt, null, processedProfiles)
  if (!next) return false
  setActiveProfileId(next)
  pendingAutoRun = autoRunScheduledAt
  mainWindowRef.reload()
  return true
}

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
  if (continueWithNextProfile()) return
  await runDailyArchive().catch(console.error)
  app.quit()
}

export function registerIpcHandlers (mainWindow, invokedAt) {
  mainWindowRef = mainWindow
  // Execução agendada pendente (inclusive a que ficou para depois de uma
  // atualização obrigatória, que reinicia o app): retomada ao liberar.
  const savedRun = lastExportStore.get('pendingScheduledRun')
  pendingAutoRun = savedRun ? new Date(savedRun) : null
  if (!Number.isFinite(pendingAutoRun?.getTime())) pendingAutoRun = null
  let scheduledOnly = !!pendingAutoRun || process.argv.includes(AUTO_RUN_ARG)
  function queueScheduledRun (date) {
    pendingAutoRun ??= date
    lastExportStore.set('pendingScheduledRun', pendingAutoRun.toISOString())
  }
  // Rede de segurança: tentativa automática escondida que travou não fica
  // aberta pra sempre em segundo plano.
  if (process.argv.includes(AUTO_RUN_ARG)) {
    setTimeout(() => { if (!mainWindow.isDestroyed() && !mainWindow.isVisible()) app.quit() }, 60 * 60_000).unref?.()
  }
  if (process.argv.includes(AUTO_RUN_ARG)) queueScheduledRun(invokedAt)

  app.on('second-instance', (_event, argv, _directory, data) => {
    if (!argv.includes(AUTO_RUN_ARG)) {
      scheduledOnly = false
      if (mainWindow.isMinimized()) mainWindow.restore()
      revealWindow(mainWindow)
      return
    }
    const scheduledAt = data?.invokedAt ? new Date(data.invokedAt) : new Date()
    if (!Number.isFinite(scheduledAt.getTime())) return
    if (updater.getUpdateState().phase !== 'ready') {
      queueScheduledRun(scheduledAt)
      return
    }
    if (!monthly.hasScheduledWork(scheduledAt)) {
      // Só a cópia diária do acervo, em segundo plano.
      void runDailyArchive().catch(console.error)
      return
    }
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
  ipcMain.handle('export:exportGrid', (_e, payload) => exportIpc.exportGrid(payload))
  ipcMain.handle('export:getLastSuccess', () => exportIpc.getLastSuccess())

  ipcMain.handle('settings:getDestinationFolder', () => settings.getDestinationFolder())
  ipcMain.handle('settings:setDestinationFolder', () => settings.setDestinationFolder())
  ipcMain.handle('settings:getCompany', () => settings.getCompany())
  ipcMain.handle('settings:setCompany', (_e, payload) => settings.setCompany(payload))
  ipcMain.handle('settings:getSoftwareHouse', () => settings.getSoftwareHouse())
  ipcMain.handle('settings:setSoftwareHouse', (_e, payload) => settings.setSoftwareHouse(payload))
  ipcMain.handle('settings:getLicense', () => settings.getLicense())
  ipcMain.handle('settings:detectCompanyFromXml', () => detectCompanyFromXml())
  ipcMain.handle('settings:unlockSoftwareHouse', (_e, payload) => settings.unlockSoftwareHouse(payload))
  ipcMain.handle('settings:isSoftwareHouseUnlocked', () => settings.isSoftwareHouseUnlocked())
  ipcMain.handle('settings:getDashboardAccess', () => settings.getDashboardAccess())
  ipcMain.handle('settings:setDashboardAccess', (_e, enabled) => settings.setDashboardAccess(enabled))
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
  ipcMain.handle('archive:runNow', () => runDailyArchive({ force: true, onlyCurrent: true }))
  ipcMain.handle('archive:setEnabled', async (_e, enabled) => {
    setArchiveEnabled(enabled)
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
  ipcMain.handle('validation:run', (_e, rows, period, sourceErrors, automatic) => {
    updater.assertOperationReady()
    return validation.run(rows, period, sourceErrors, automatic)
  })
  ipcMain.handle('validation:cancel', () => validation.cancel())

  ipcMain.handle('app:getVersion', () => app.getVersion())
  ipcMain.handle('app:quit', () => {
    // Escondido (envio automático): antes de fechar, a próxima empresa.
    if (continueWithNextProfile()) return
    app.quit()
  })
  ipcMain.handle('app:getUpdateState', () => updater.getUpdateState())
  ipcMain.handle('app:runBnf', () => runBnf())
  ipcMain.handle('app:consumeAutoRun', async () => {
    // Atualização obrigatória ainda em andamento: a execução espera.
    if (updater.getUpdateState().phase !== 'ready') return null
    const scheduledAt = pendingAutoRun
    // Escondido: começa pela empresa que tem envio a fazer (troca e recarrega).
    if (scheduledAt && !mainWindow.isVisible()) {
      autoRunScheduledAt = scheduledAt
      const target = monthly.profileWithWork(new Date(), scheduledAt, getActiveProfileId(), processedProfiles)
      if (target && target !== getActiveProfileId()) {
        setActiveProfileId(target)
        mainWindow.reload()
        return { reload: true }
      }
      processedProfiles.push(getActiveProfileId())
    }
    pendingAutoRun = null
    if (scheduledAt) lastExportStore.set('pendingScheduledRun', null)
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
  // Multiempresa
  ipcMain.handle('profiles:list', () => ({ active: getActiveProfileId(), profiles: listProfiles() }))
  ipcMain.handle('profiles:needsChoice', () =>
    listProfileIds().length > 1 && !profileChosen && !pendingAutoRun && mainWindow.isVisible())
  ipcMain.handle('profiles:setActive', (_e, id) => {
    setActiveProfileId(id)
    profileChosen = true
    return { ok: true }
  })
  ipcMain.handle('profiles:create', () => {
    const id = createProfile()
    setActiveProfileId(id)
    profileChosen = true
    return { ok: true, id }
  })
  // Empresa achada nos XMLs de conexões desta: cria a empresa e leva para ela
  // essas conexões (com SQL e pastas iguais às da empresa atual).
  ipcMain.handle('profiles:createFromConnections', (_e, payload) => {
    const ids = new Set(payload?.connectionIds ?? [])
    const todas = store.get('connections')
    const levar = todas.filter((c) => ids.has(c.id))
    if (!levar.length) return { ok: false, message: 'Nenhuma conexão selecionada.' }
    const id = createProfile({
      connections: levar,
      customSql: store.get('customSql'),
      destinationFolder: store.get('destinationFolder'),
      searchFolders: store.get('searchFolders'),
      nfeCopyFolders: store.get('nfeCopyFolders'),
      company: { cnpj: String(payload?.cnpj ?? ''), razaoSocial: String(payload?.razaoSocial ?? ''), name: String(payload?.fantasia || payload?.razaoSocial || ''), email: '' }
    })
    store.set('connections', todas.filter((c) => !ids.has(c.id)))
    return { ok: true, id }
  })
  // Tela Empresas: nome fantasia e e-mail do contador de cada empresa
  // (CNPJ e razão social vêm dos XMLs e não se editam aqui).
  ipcMain.handle('profiles:update', (_e, id, payload) => {
    if (!listProfileIds().includes(id)) return { ok: false, message: 'Empresa não encontrada.' }
    withProfile(id, () => {
      const company = store.get('company') ?? {}
      store.set('company', {
        ...company,
        name: String(payload?.name ?? company.name ?? '').trim(),
        email: String(payload?.companyEmail ?? company.email ?? '').trim()
      })
      const accountant = store.get('accountant') ?? {}
      store.set('accountant', { ...accountant, email: String(payload?.accountantEmail ?? '').trim() })
    })
    return { ok: true }
  })
  ipcMain.handle('profiles:delete', (_e, id) => {
    // Apaga as configurações da empresa: só com o login do suporte.
    if (!settings.isSoftwareHouseUnlocked()) return { ok: false, message: 'Desbloqueie com o login do suporte para excluir uma empresa.' }
    try {
      deleteProfile(id)
      return { ok: true }
    } catch (err) {
      return { ok: false, message: err.message }
    }
  })
  ipcMain.handle('monthly:otherPending', () => monthly.otherProfilesWithWork())
  ipcMain.handle('monthly:runForProfile', (_e, id) => {
    setActiveProfileId(id)
    profileChosen = true
    pendingAutoRun = new Date()
    return { ok: true }
  })


  // Atualização obrigatória antes de consultar, validar ou enviar (também
  // nas aberturas pelo Agendador). Liberado, segue a inicialização.
  updater.startUpdater(mainWindow, () => {
    migrateLegacyConfigIfEmpty()
    if ((monthlyEnabledAnywhere() || isArchiveEnabledAnywhere()) && store.get('monthlyScheduleVersion') !== MONTHLY_SCHEDULE_VERSION) {
      void settings.syncAutoOpenTask().then((result) => {
        if (!result.ok) console.warn(result.message)
      }).catch(console.error)
    }
    // Aberto só pela tarefa agendada e sem envio a fazer: cópia do acervo e fecha.
    if (scheduledOnly && pendingAutoRun && !monthly.hasScheduledWork(pendingAutoRun) &&
        !monthly.hasScheduledWork(new Date())) {
      lastExportStore.set('pendingScheduledRun', null)
      pendingAutoRun = null
      if (!mainWindow.isVisible()) void quitQuietly()
      else scheduledOnly = false
    }
  })
}
