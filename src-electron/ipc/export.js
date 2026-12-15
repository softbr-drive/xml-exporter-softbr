import { app, dialog, BrowserWindow } from 'electron'
import path from 'node:path'
import fs from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { store, lastExportStore } from '../lib/store.js'
import { buildLogWorkbookBuffer } from '../lib/xlsxReport.js'
import { buildGridXlsx, buildGridCsv, buildGridHtml } from '../lib/gridExport.js'
import { uploadZip, sendDownloadEmail, sendProblemsEmail, UploadError } from '../lib/xmlUpload.js'

// archiver é CommonJS; require() evita problemas de interop ESM/CJS
// que o bundler do processo main do Electron introduz com "import default".
// A partir da v8, o pacote expõe classes (ZipArchive) em vez da antiga
// função fábrica archiver('zip', opts). Carregado sob demanda, não no topo
// do módulo: um require() no topo roda na inicialização do app — se o
// pacote faltar no build, travava o app inteiro ao abrir, não só o .zip.
const require = createRequire(import.meta.url)
let ZipArchive = null
function getZipArchive () {
  if (!ZipArchive) ({ ZipArchive } = require('archiver'))
  return ZipArchive
}

const ZIP_LEVEL = 9

function sanitizeFileName (value) {
  return String(value ?? '').replace(/[\\/:*?"<>|]/g, '_')
}

function fileNameFor (item) {
  return `${sanitizeFileName(item.chave)}.xml`
}

function toBuffer (xmlContent) {
  if (Buffer.isBuffer(xmlContent)) return xmlContent
  // A coluna de origem (XmlContent64) guarda o XML codificado em base64.
  return Buffer.from(xmlContent ?? '', 'base64')
}

async function resolveDestinationDir () {
  const configured = store.get('destinationFolder')
  if (configured) return configured

  const result = await dialog.showOpenDialog({ properties: ['openDirectory'] })
  if (result.canceled || result.filePaths.length === 0) return null
  return result.filePaths[0]
}

// EBUSY/EPERM/EACCES ao salvar quase sempre é o arquivo de destino aberto em
// outro programa (Excel, leitor de PDF, etc.) ou sem permissão de escrita no
// local escolhido — não um bug. Em vez de deixar o erro cru do Node subir
// pelo IPC ("Error invoking remote method..."), traduz pra uma mensagem que
// a pessoa consegue agir (fechar o arquivo e tentar de novo).
async function writeFileSafe (filePath, data, options) {
  try {
    await fs.writeFile(filePath, data, options)
    return { ok: true, path: filePath }
  } catch (err) {
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
      return {
        ok: false,
        message: `Não foi possível salvar "${path.basename(filePath)}": o arquivo está aberto em outro programa ` +
          '(ex.: Excel) ou sem permissão de escrita nesse local. Feche-o e tente novamente.'
      }
    }
    throw err
  }
}

export async function downloadOne (item) {
  if (!item?.xmlContent) {
    return { ok: false, message: 'Esta nota não possui XML disponível.' }
  }

  const dir = await resolveDestinationDir()
  if (!dir) return { ok: false, message: 'Nenhuma pasta de destino selecionada.' }
  await fs.mkdir(dir, { recursive: true }).catch(() => {})

  return writeFileSafe(path.join(dir, fileNameFor(item)), toBuffer(item.xmlContent))
}

function writeZip (zipPath, entries) {
  return new Promise((resolve, reject) => {
    const output = createWriteStream(zipPath)
    const archive = new (getZipArchive())({ zlib: { level: ZIP_LEVEL } })

    output.on('close', resolve)
    output.on('error', reject)
    archive.on('error', reject)
    archive.pipe(output)

    for (const entry of entries) {
      archive.append(entry.data, { name: entry.name })
    }

    archive.finalize()
  })
}

// Um único .zip, sem divisão em partes (o envio vai pro S3, que aceita o
// arquivo completo), com os XMLs e o relatório .xlsx em pastas separadas. `onProgress`
// recebe uma frase curta do passo atual, exibida na tela enquanto o
// arquivo é gerado.
export async function downloadZip (items, period, onProgress = () => {}) {
  // NF-e das pastas avulsas já vêm na seleção (a consulta as traz como a
  // conexão "Pasta de NF-e avulsa"), então o .zip é só o que está selecionado.
  const validItems = (items ?? []).filter((item) => item.xmlContent)
  if (validItems.length === 0) {
    return { ok: false, message: 'Nenhuma nota selecionada possui XML disponível.' }
  }

  onProgress('Aguardando a pasta de destino...')
  const dir = await resolveDestinationDir()
  if (!dir) return { ok: false, message: 'Nenhuma pasta de destino selecionada.' }
  // A pasta configurada pode não existir neste computador (ex.: C:\Softbr\XML
  // vindo do pacote da Software House): cria antes de gravar o .zip.
  try {
    await fs.mkdir(dir, { recursive: true })
  } catch (err) {
    return {
      ok: false,
      message: `Não foi possível criar a pasta de destino "${dir}" (${err.code ?? err.message}). ` +
        'Escolha outra pasta em Configurações > Pastas.'
    }
  }

  onProgress('Gerando relatório .xlsx...')
  const reportBuffer = await buildLogWorkbookBuffer(validItems, period?.collectionDate)

  // Estrutura do .zip: log/ com o relatório e xml/ com as notas.
  const xmlEntries = validItems.flatMap((item) => {
    const par = item.inutilizacaoXmls
    if (par) {
      const base = sanitizeFileName(item.chave)
      return [
        { name: `xml/${base}-env.xml`, data: toBuffer(par.envio) },
        { name: `xml/${base}-ret.xml`, data: toBuffer(par.retorno) }
      ]
    }
    return [{ name: `xml/${fileNameFor(item)}`, data: toBuffer(item.xmlContent) }]
  })
  const entries = [{ name: 'log/Relatorio_XML.xlsx', data: reportBuffer }, ...xmlEntries]

  // Nome: "<CNPJ>-<fantasia>-<AAAA.MM da data inicial>.zip".
  const company = store.get('company')
  const [year, month] = String(period?.dataInicial ?? '').split('-')
  const baseName = [
    company?.cnpj,
    sanitizeFileName(company?.name).trim().replace(/[. ]+$/, ''),
    year && month ? `${year}.${month}` : ''
  ].filter(Boolean).join('-')
  const zipPath = path.join(dir, `${baseName || 'NFe-Export'}.zip`)

  onProgress(`Compactando ${validItems.length} XML(s) no arquivo .zip...`)
  try {
    await writeZip(zipPath, entries)
  } catch (err) {
    if (err.code === 'ENOENT') {
      return { ok: false, message: `Não foi possível salvar o .zip em "${dir}": pasta não encontrada. Confira em Configurações > Pastas.` }
    }
    if (['EBUSY', 'EPERM', 'EACCES'].includes(err.code)) {
      return {
        ok: false,
        message: `Não foi possível salvar "${path.basename(zipPath)}": o destino está aberto em outro programa ` +
          'ou sem permissão de escrita. Feche-o e tente novamente.'
      }
    }
    throw err
  }

  return { ok: true, path: zipPath, fileCount: xmlEntries.length }
}

// A logo fica salva como data URL ("data:image/png;base64,..."); pro email
// vai separada em tipo + base64 puro, ou null se não houver logo.
function splitDataUrl (dataUrl) {
  const match = /^data:([^;,]+);base64,(.+)$/.exec(String(dataUrl ?? ''))
  return match ? { mimeType: match[1], base64: match[2] } : null
}

function formatIsoDate (iso) {
  const [y, m, d] = String(iso ?? '').split('-')
  return d ? `${d}/${m}/${y}` : ''
}

// Contrato com o backend: manda todos os dados das partes e é ele quem
// decide assunto, saudação e corpo do email.
function emailParties () {
  const company = store.get('company')
  const accountant = store.get('accountant')
  const softwareHouse = store.get('softwareHouse')
  return {
    empresa: { cnpj: company?.cnpj ?? '', nome: company?.name ?? '', email: company?.email ?? '' },
    contador: {
      cnpj: accountant?.cnpj ?? '',
      nome: accountant?.name ?? '',
      whatsapp: accountant?.whatsapp ?? '',
      email: accountant?.email ?? ''
    },
    softwareHouse: {
      cnpj: softwareHouse?.cnpj ?? '',
      nome: softwareHouse?.name ?? '',
      whatsapp: softwareHouse?.whatsapp ?? '',
      email: softwareHouse?.email ?? '',
      logo: splitDataUrl(softwareHouse?.logo)
    }
  }
}

function sequenceSummary (row) {
  return {
    cnpj: row.cnpj,
    serie: row.serie,
    numeroInicial: row.numeroInicial,
    numeroFinal: row.numeroFinal,
    quantidadeEsperada: row.quantidadeEsperada,
    quantidadeEncontrada: row.quantidadeEncontrada
  }
}

// Validação com lacunas que não foram encontradas em lugar nenhum (NFC-e do
// banco ou NF-e das pastas avulsas) ou com outros problemas (conexão que
// falhou na consulta, pasta de busca inacessível): manda só pra Software
// House, que dá o suporte, um email com o relatório no corpo, sem .zip. Roda
// sozinho ao fim de cada "Validar / Auditar", mas validar de novo o mesmo
// período com o mesmo resultado não repete o email. Devolve null quando não
// há problema.
export async function sendProblemsReport (result, period, sourceErrors = [], onProgress = () => {}) {
  const series = [
    ...(result.reportRows ?? [])
      .filter((r) => r.lacunasNaoRecuperadas.length > 0)
      .map((r) => ({ tipo: 'NFC-e', conexao: r.conexao, ...sequenceSummary(r), numeros: r.lacunasNaoRecuperadas })),
    ...(result.nfeFolderValidation ?? [])
      .filter((r) => r.lacunas.length > 0)
      .map((r) => ({ tipo: 'NF-e', conexao: 'Pasta de NF-e avulsa', ...sequenceSummary(r), numeros: r.lacunas }))
  ]
  const problemas = [
    // Já vêm prontas da consulta ("CONEXAO: erro", "Pasta de NF-e avulsa ...").
    ...sourceErrors.map(String),
    ...(result.inaccessibleFolders ?? []).map((f) => `Pasta de busca "${f}": pasta não encontrada ou sem acesso`)
  ]
  if (series.length === 0 && problemas.length === 0) return null

  const cnpj = store.get('company')?.cnpj
  if (!cnpj) {
    return { sent: false, message: 'Relatório de problemas não enviado por email: cadastre o CNPJ da empresa (menu Empresas).' }
  }
  const softwareHouseEmail = String(store.get('softwareHouse')?.email ?? '').trim()
  if (!softwareHouseEmail) {
    return {
      sent: false,
      message: 'Relatório de problemas não enviado por email: cadastre o email da Software House (menu Software House).'
    }
  }
  const to = [softwareHouseEmail]

  const lacunas = { total: series.reduce((sum, s) => sum + s.numeros.length, 0), series }
  const periodo = { inicio: period?.dataInicial ?? '', fim: period?.dataFinal ?? '' }
  const signature = createHash('sha256').update(JSON.stringify({ cnpj, to, periodo, lacunas, problemas })).digest('hex')
  if (lastExportStore.get('lastProblemsReport')?.signature === signature) {
    return {
      sent: false,
      skipped: true,
      message: 'O relatório com esses mesmos problemas já tinha sido enviado por email; não foi enviado de novo.'
    }
  }

  const resumo = [
    lacunas.total > 0 ? `${lacunas.total} nota(s) faltando na sequência que não foram localizadas` : null,
    problemas.length > 0 ? `${problemas.length} outro(s) problema(s)` : null
  ].filter(Boolean).join(' e ')

  onProgress()
  try {
    await sendProblemsEmail({
      cnpj,
      to,
      ...emailParties(),
      periodo,
      lacunas,
      problemas,
      message: `A validação dos XMLs de ${formatIsoDate(periodo.inicio)} a ${formatIsoDate(periodo.fim)} encontrou ` +
        `${resumo}. O arquivo não foi enviado; verifique os itens abaixo.`
    })
  } catch (err) {
    if (!(err instanceof UploadError)) throw err
    return { sent: false, message: `Relatório de problemas não enviado por email: ${err.message}` }
  }

  lastExportStore.set('lastProblemsReport', { signature, to, period, sentAt: new Date().toISOString() })
  return { sent: true, to }
}

// "Enviar": gera o .zip exatamente como "Baixar .zip" (fica salvo também na
// pasta de destino), envia pro storage da SoftBR e manda o link de download
// por email pros destinatários escolhidos no diálogo. `onUploadProgress(sent,
// total)` alimenta a barra de progresso. O `key` de cada envio é guardado
// em `uploadHistory`, já que as URLs devolvidas pelo serviço expiram,
// junto com os emails de destino escolhidos no diálogo de envio.
export async function sendZip (items, period, emails, onProgress = () => {}, onUploadProgress = () => {}, existingZip = null, automatic = false) {
  const cnpj = store.get('company')?.cnpj
  if (!cnpj) {
    return { ok: false, message: 'Cadastre o CNPJ da empresa (menu Empresas) antes de enviar.' }
  }

  // Reenvio: se o .zip de um envio anterior desta validação ainda existe no
  // disco, manda ele de novo em vez de gerar tudo outra vez.
  let zip = null
  if (existingZip?.path) {
    const stillThere = await fs.access(existingZip.path).then(() => true, () => false)
    if (stillThere) zip = { ok: true, path: existingZip.path, fileCount: existingZip.fileCount }
  }
  if (!zip) zip = await downloadZip(items, period, onProgress)
  if (!zip.ok) return zip

  onProgress('Enviando .zip para a contabilidade...')
  let uploaded
  try {
    uploaded = await uploadZip({
      cnpj,
      filePath: zip.path,
      filename: path.basename(zip.path),
      onProgress: onUploadProgress,
      onRetry: (attempt, max) => onProgress(`A conexão falhou. Tentando enviar o .zip de novo (tentativa ${attempt} de ${max})...`)
    })
  } catch (err) {
    if (err instanceof UploadError) {
      return { ok: false, message: `${err.message} O .zip ficou salvo em ${zip.path}.` }
    }
    throw err
  }

  // O arquivo já está no storage a partir daqui: uma falha no email não
  // desfaz o envio, só volta como aviso (`emailError`) junto do sucesso.
  onProgress(`Enviando email com o link de download para ${emails.join(', ')}...`)
  let emailError = null
  try {
    const periodo = `${formatIsoDate(period?.dataInicial)} a ${formatIsoDate(period?.dataFinal)}`
    await sendDownloadEmail({
      cnpj: uploaded.cnpj ?? cnpj,
      key: uploaded.key,
      to: emails,
      ...emailParties(),
      arquivo: { nome: path.basename(zip.path), quantidadeXml: zip.fileCount },
      periodo: { inicio: period?.dataInicial ?? '', fim: period?.dataFinal ?? '' },
      onRetry: (attempt, max) => onProgress(`O serviço de email não respondeu. Tentando de novo (tentativa ${attempt} de ${max})...`),
      message: `Segue o arquivo com ${zip.fileCount} XML(s) de notas fiscais e o relatório de auditoria, ` +
        `referente ao período de ${periodo}.\n\nTOTVS Food Xml · Versão ${app.getVersion()} · ` +
        (automatic ? 'Envio automático' : 'Envio manual')
    })
  } catch (err) {
    if (!(err instanceof UploadError)) throw err
    emailError = err.message
  }

  const entry = {
    cnpj,
    key: uploaded.key,
    fileName: path.basename(zip.path),
    size: uploaded.size,
    period,
    emails: emails ?? [],
    emailSent: !emailError,
    uploadedAt: new Date().toISOString()
  }
  store.set('uploadHistory', [entry, ...store.get('uploadHistory')].slice(0, 200))
  // Sucesso = arquivo no storage, mesmo que só o email tenha falhado.
  lastExportStore.set('lastSuccess', { ...entry, cnpj })

  if (emailError) {
    try {
      await sendProblemsReport({}, period, [
        'O ZIP foi carregado, mas falhou o envio do e-mail com o link para a contabilidade.',
        emailError
      ])
    } catch (err) {
      console.warn('Não foi possível avisar a Software House sobre a falha de e-mail:', err.message)
    }
  }

  return {
    ok: true,
    path: zip.path,
    key: uploaded.key,
    fileCount: zip.fileCount,
    emailError,
    lastSuccess: lastExportStore.get('lastSuccess')
  }
}

export function getLastSuccess () {
  return lastExportStore.get('lastSuccess')
}

export async function downloadReportCsv ({ csv, fileName }) {
  const result = await dialog.showSaveDialog({
    defaultPath: sanitizeFileName(fileName) || 'relatorio-quebras.csv',
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  })
  if (result.canceled || !result.filePath) {
    return { ok: false, message: 'Operação cancelada.' }
  }

  // BOM UTF-8 para o Excel reconhecer acentuação sem precisar configurar a importação.
  return writeFileSafe(result.filePath, '﻿' + (csv ?? ''), 'utf-8')
}

export async function downloadReceiptPdf ({ html, fileName }) {
  const result = await dialog.showSaveDialog({
    defaultPath: sanitizeFileName(fileName) || 'cupom.pdf',
    filters: [{ name: 'PDF', extensions: ['pdf'] }]
  })
  if (result.canceled || !result.filePath) {
    return { ok: false, message: 'Operação cancelada.' }
  }

  // O backend de impressão do Electron/Chromium ignora "@page { size: 80mm auto }"
  // (altura automática) e cai para o tamanho Letter padrão, mesmo com
  // preferCSSPageSize. Por isso medimos a altura real do conteúdo (já
  // renderizado com 80mm de largura fixa via CSS) e informamos um pageSize
  // explícito, replicando o comportamento de uma impressora térmica.
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  try {
    await win.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(html)}`)
    const heightPx = await win.webContents.executeJavaScript('document.documentElement.scrollHeight')
    const pdfBuffer = await win.webContents.printToPDF({
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
      pageSize: { width: 80 / 25.4, height: Math.max(heightPx + 4, 40) / 96 }
    })
    return await writeFileSafe(result.filePath, pdfBuffer)
  } finally {
    win.destroy()
  }
}

// Grade da tela inicial em Excel, CSV ou PDF (ver lib/gridExport.js).
const GRID_FORMATOS = {
  xlsx: { name: 'Excel', ext: 'xlsx' },
  csv: { name: 'CSV', ext: 'csv' },
  pdf: { name: 'PDF', ext: 'pdf' }
}
export async function exportGrid (payload) {
  const fmt = GRID_FORMATOS[payload?.formato]
  if (!fmt) return { ok: false, message: 'Formato de exportação desconhecido.' }
  if (!Array.isArray(payload.colunas) || !Array.isArray(payload.linhas)) {
    return { ok: false, message: 'Nada para exportar.' }
  }
  const result = await dialog.showSaveDialog({
    defaultPath: `${sanitizeFileName(payload.nomeArquivo) || 'notas'}.${fmt.ext}`,
    filters: [{ name: fmt.name, extensions: [fmt.ext] }]
  })
  if (result.canceled || !result.filePath) return { ok: false, message: 'Operação cancelada.' }

  if (fmt.ext === 'xlsx') return writeFileSafe(result.filePath, await buildGridXlsx(payload))
  if (fmt.ext === 'csv') return writeFileSafe(result.filePath, buildGridCsv(payload), 'utf-8')

  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true } })
  try {
    await win.loadURL(`data:text/html;charset=UTF-8,${encodeURIComponent(buildGridHtml(payload))}`)
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      landscape: true,
      pageSize: 'A4',
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate: '<div style="font-size:7px;width:100%;text-align:right;padding-right:10mm;color:#888">' +
        'Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>'
    })
    return await writeFileSafe(result.filePath, pdf)
  } finally {
    win.destroy()
  }
}
