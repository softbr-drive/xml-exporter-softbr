import { app, BrowserWindow, Menu, dialog } from 'electron'
import path from 'node:path'
import os from 'node:os'
import {
  registerQuasarRuntime,
  resolveElectronAssetsPath
} from '#q-app/electron/main'
// Import dinâmico, não estático: `ipc/index.js` encadeia import de todo o
// resto do app (connections, query, export, validation...), e um import
// estático que falhar (ex.: dependência faltando no pacote, como já
// aconteceu com o exceljs) trava o processo principal ANTES de qualquer
// código nosso rodar — nem o window.whenReady chega a executar, e não dá
// pra capturar isso com try/catch. Import dinâmico dentro de whenReady()
// permite capturar a falha e tentar `attemptRecoveryViaUpdate` abaixo.

// needed in case process is undefined under Linux
const platform = process.platform || os.platform()

// Nome técnico fixo do app, usado só para definir a pasta de userData
// (%APPDATA%/xml-exporter-softbr). Precisa ficar estável independente do
// productName/título de exibição, senão trocar o título muda a pasta onde
// as conexões salvas ficam e "perde" os dados já salvos — já aconteceu de
// verdade (conexões de produção foram parar em "%APPDATA%/Gerador de
// Arquivos XML - SoftBR" numa instalação real) porque um import ESTÁTICO
// construía o electron-store (lib/store.js) antes dessa linha rodar.
// setPath() abaixo é redundante com setName() de propósito: não queremos
// depender só do efeito indireto de setName() sobre o userData padrão do
// Electron — se algum refactor futuro reintroduzir um import estático cedo
// demais, pelo menos o caminho fica explícito e óbvio aqui.
app.setName('xml-exporter-softbr')
app.setPath('userData', path.join(app.getPath('appData'), 'xml-exporter-softbr'))

// `hidden`: aberto pela tarefa agendada para o envio mensal. A tentativa
// roda sem aparecer; a janela só é mostrada para avisar (ver ipc/index.js).
function createWindow ({ hidden = false } = {}) {
  /**
   * Initial window options
   */
  const mainWindow = new BrowserWindow({
    title: `TOTVS Food Xml - ${app.getVersion()}`,
    icon: resolveElectronAssetsPath('icons/icon.png'), // Windows and Linux
    width: 1200,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    useContentSize: true,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      // https://v2.quasar.dev/quasar-cli-vite/developing-electron-apps/electron-preload-script
      preload: path.join(import.meta.dirname, 'electron-preload.cjs')
    }
  })

  // Mantém "TOTVS Food Xml - versão" na barra da janela (a página mudaria
  // o título para o productName ao carregar).
  mainWindow.on('page-title-updated', (event) => event.preventDefault())

  mainWindow.once('ready-to-show', () => {
    if (hidden) return
    mainWindow.maximize()
    mainWindow.show()
  })

  if (import.meta.env.QUASAR_DEBUG) {
    // if on DEV or Production with debug enabled
    mainWindow.webContents.openDevTools()
  } else {
    // we're on production; no access to devtools pls
    mainWindow.webContents.on('devtools-opened', () => {
      mainWindow.webContents.closeDevTools()
    })
  }

  return mainWindow
}

// Carregar a página é separado de criar a janela: os handlers de IPC
// precisam estar registrados ANTES do renderer subir — o router já chama
// window.api.* no boot (configuração inicial), antes de qualquer tela
// montar, e um invoke sem handler falha com "No handler registered".
async function loadWindow (mainWindow) {
  if (import.meta.env.QUASAR_DEV) {
    await mainWindow.loadURL(import.meta.env.QUASAR_APP_URL)
  } else {
    await mainWindow.loadFile('index.html')
  }
}

let recovering = false

// Se o processo principal falhar ao carregar (ex.: dependência faltando no
// pacote — já aconteceu com o exceljs), não tem como consertar essa versão
// em memória, mas uma versão mais nova já publicada pode ter a correção.
// Em vez de deixar só o diálogo nativo de crash do Electron e um app morto,
// tenta buscar e instalar uma atualização antes de desistir de verdade.
async function attemptRecoveryViaUpdate (err) {
  if (recovering) return
  recovering = true

  console.error('Falha crítica ao iniciar o app:', err)

  if (!app.isPackaged) {
    // Em dev não tem update pra buscar (electron-updater nem funciona fora
    // de app empacotado) — só mostra o erro de verdade, sem fingir que vai
    // se resolver sozinho.
    dialog.showErrorBox('Erro ao iniciar', `O aplicativo não conseguiu iniciar:\n\n${err?.stack ?? err}`)
    app.quit()
    return
  }

  dialog.showMessageBoxSync({
    type: 'info',
    title: 'Problema ao iniciar',
    message: 'O aplicativo encontrou um problema ao iniciar. Procurando uma atualização que pode corrigir isso automaticamente...'
  })

  let updateHandled = false
  try {
    // Import direto do pacote, não do nosso ipc/updater.js — esse também
    // faz parte da cadeia de import que pode ter falhado, então a
    // recuperação não pode depender dela ter funcionado.
    const { autoUpdater } = await import('electron-updater')
    autoUpdater.autoDownload = true

    const updateAvailable = await new Promise((resolve) => {
      autoUpdater.once('update-available', () => resolve(true))
      autoUpdater.once('update-not-available', () => resolve(false))
      autoUpdater.once('error', () => resolve(false))
      autoUpdater.checkForUpdates().catch(() => resolve(false))
    })

    if (updateAvailable) {
      updateHandled = await new Promise((resolve) => {
        autoUpdater.once('update-downloaded', () => resolve(true))
        autoUpdater.once('error', () => resolve(false))
      })
      if (updateHandled) {
        autoUpdater.quitAndInstall()
        return
      }
    }
  } catch (updateErr) {
    console.error('Falha também ao buscar atualização automática:', updateErr)
  }

  dialog.showErrorBox(
    'Não foi possível iniciar',
    'O aplicativo não conseguiu iniciar e não encontramos uma atualização automática para corrigir isso agora. ' +
      'Tente reinstalar baixando a versão mais recente, ou entre em contato com o suporte.'
  )
  app.quit()
}

const invokedAt = new Date()
if (!app.requestSingleInstanceLock({ invokedAt: invokedAt.toISOString() })) app.quit()
else void app.whenReady().then(async () => {
  Menu.setApplicationMenu(null)
  registerQuasarRuntime()
  let mainWindow

  try {
    const { AUTO_RUN_ARG } = await import('./lib/scheduledTask.js')
    const { hasScheduledWork } = await import('./ipc/monthly.js')
    if (process.argv.includes(AUTO_RUN_ARG) && !hasScheduledWork(invokedAt)) {
      // Aberto pela tarefa agendada sem envio mensal a fazer: só a cópia
      // diária do acervo e a verificação de atualização, sem janela.
      const { checkScheduledUpdates, waitForPendingUpdate } = await import('./ipc/updater.js')
      const { runDailyArchive } = await import('./lib/xmlArchive.js')
      checkScheduledUpdates()
      await runDailyArchive().catch((err) => console.error('Acervo diário:', err))
      await waitForPendingUpdate()
      app.quit()
      return
    }
    const { registerIpcHandlers } = await import('./ipc/index.js')
    mainWindow = createWindow({ hidden: process.argv.includes(AUTO_RUN_ARG) })
    registerIpcHandlers(mainWindow, invokedAt)
  } catch (err) {
    await attemptRecoveryViaUpdate(err)
    return
  }

  await loadWindow(mainWindow)

  // Com a janela aberta (uso normal ou envio mensal), a cópia do dia roda em
  // segundo plano; conexão já copiada hoje não é consultada de novo.
  import('./lib/xmlArchive.js')
    .then(({ runDailyArchive }) => runDailyArchive())
    .catch((err) => console.error('Acervo diário:', err))

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      loadWindow(createWindow())
    }
  })
})

// Rede de segurança pra qualquer outra falha síncrona não tratada durante a
// inicialização que escape do try/catch acima (ex.: erro dentro do próprio
// createWindow/registerQuasarRuntime). Só dispara a recuperação uma vez.
process.on('uncaughtException', (err) => {
  if (BrowserWindow.getAllWindows().length === 0) {
    attemptRecoveryViaUpdate(err)
  } else {
    console.error('Erro não tratado (app já iniciado):', err)
  }
})

app.on('window-all-closed', () => {
  if (platform !== 'darwin') {
    app.quit()
  }
})
