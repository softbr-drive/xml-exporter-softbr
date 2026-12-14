import { createRequire } from 'node:module'
import { parseXmlDetalhado } from './notaValidation.js'
import { extractXmlFields } from './xmlFields.js'
import { buildDashboard } from '../../src/utils/dashboard.js'

// exceljs é CommonJS; require() evita problemas de interop ESM/CJS que o
// bundler do processo main do Electron introduz com "import default".
// Carregado sob demanda (só dentro de buildLogWorkbookBuffer), não no topo
// do módulo: um require() no topo roda assim que este arquivo é importado —
// e este arquivo é importado em cadeia a partir de electron-main.js logo na
// inicialização do app (main.js -> ipc/index.js -> ipc/export.js -> aqui).
// Se o pacote estiver faltando no build (já aconteceu), isso travava o app
// inteiro ao abrir, não só o botão "Baixar .zip".
const require = createRequire(import.meta.url)
let ExcelJS = null
function getExcelJS () {
  if (!ExcelJS) ExcelJS = require('exceljs')
  return ExcelJS
}

const HEADER_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } }
const HEADER_FONT = { color: { argb: 'FFFFFFFF' }, bold: true }
const THIN_GRAY_BORDER = { style: 'thin', color: { argb: 'FFBFBFBF' } }
const BORDERS = { top: THIN_GRAY_BORDER, left: THIN_GRAY_BORDER, bottom: THIN_GRAY_BORDER, right: THIN_GRAY_BORDER }

const FILL_AUTORIZADO = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFC6EFCE' } }
const FILL_CANCELADO = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFC7CE' } }
const FILL_REJEITADO = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEB9C' } }

const MOEDA_FMT = '"R$" #,##0.00'

// Garante tipo numérico puro pra série/número: uma instalação pode gravar
// série com zero à esquerda ("004"), enquanto número decodificado de chave
// recuperada em pasta já vem sempre numérico — sem normalizar, "004" e 4
// formam chaves de agrupamento diferentes e a mesma série "duplica" no
// relatório (é exatamente isso que o `toNumber` em query.js também evita
// na origem; aqui é só uma segunda camada de proteção).
function toNumberOrNull (value) {
  return value !== undefined && value !== null && value !== '' ? Number(value) : null
}

// Mesmo problema da série "4" vs "004": o banco pode devolver status/tipo de
// emissão em qualquer capitalização ("Autorizada", "autorizada"...), e o
// pipeline às vezes gera o valor já em CAIXA ALTA ("AUTORIZADA") pra notas
// recuperadas de pasta. Sem normalizar aqui, viram duas chaves diferentes
// nos agrupamentos do relatório (ex.: "Total por status" listando
// "AUTORIZADA" e "Autorizada" como se fossem situações distintas).
function toUpperOrEmpty (value) {
  return value ? String(value).toUpperCase().trim() : ''
}

function colLetter (n) {
  let s = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    s = String.fromCharCode(65 + rem) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

// Lê a data/hora de emissão do jeito literal gravado (string ISO do
// dhEmi/dataEmissao), sem passar por conversão de fuso horário — o que
// importa aqui é o horário local registrado pelo PDV, não o fuso da máquina
// que roda o relatório. new Date()+Intl.DateTimeFormat local deslocaria a
// data (ex.: 15/09 virando 14/09) se a máquina estiver em outro fuso.
function formatData (value) {
  if (!value) return ''
  if (typeof value === 'string') {
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (m) return `${m[3]}/${m[2]}/${m[1]}`
  }
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`
}

function formatHora (value) {
  if (!value) return ''
  if (typeof value === 'string') {
    const m = value.match(/T(\d{2}):(\d{2}):(\d{2})/)
    if (m) return `${m[1]}:${m[2]}:${m[3]}`
  }
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}:${String(d.getUTCSeconds()).padStart(2, '0')}`
}

function sanitizeFileName (value) {
  return String(value ?? '').replace(/[\\/:*?"<>|]/g, '_')
}

// Tipo "de verdade" pelo modelo fiscal (55=NF-e, 65=NFC-e) — é o espaço de
// numeração real que está sendo contado. Usado pra agrupar a análise de
// quebras: um evento de inutilização ocupa o número dentro da MESMA
// sequência NF-e/NFC-e que ele baixou, não uma categoria à parte — do
// contrário o número apareceria duas vezes: "preenchido" como inutilização
// e, ao mesmo tempo, "faltando" na sequência real.
function tipoDocumentoGrupo (parsedXml) {
  const modelo = parsedXml?.modelo
  if (modelo === '55') return 'NF-e'
  if (modelo === '65') return 'NFC-e'
  return modelo ? `Modelo ${modelo}` : 'Não identificado'
}

// Rótulo exibido na coluna "Tipo Documento" da aba XMLs — aqui sim
// "INUTILIZAÇÃO" aparece como categoria própria, só pra deixar claro
// visualmente quais linhas são evento de inutilização e não venda real.
function tipoDocumentoDisplay (item, parsedXml, grupo) {
  if (String(item.tpEmissao ?? '').toUpperCase() === 'INUTILIZAÇÃO' || parsedXml?.tipo === 'inutilizacao') return 'INUTILIZAÇÃO'
  return grupo
}

function statusKind (status) {
  const s = String(status ?? '').toLowerCase()
  if (s.includes('cancelad')) return 'cancelado'
  if (s.includes('rejeitad') || s.includes('denegad')) return 'rejeitado'
  if (s.includes('autorizad')) return 'autorizado'
  return null
}

const EMISSAO_CONTINGENCIA = /CONTING[ÊE]NCIA|OFFLINE/

function emContingencia (linha) {
  return /^CONTING[ÊE]NCIA$/.test(linha.status) ||
    ((!linha.status || statusKind(linha.status) === 'autorizado') && EMISSAO_CONTINGENCIA.test(linha.tipoEmissao))
}

function entraNoTotal (linha, kind) {
  if (linha.tipoDocumento === 'INUTILIZAÇÃO' || /INUTILIZAD/.test(linha.status) ||
      kind === 'cancelado' || kind === 'rejeitado') return false
  return kind === 'autorizado' || emContingencia(linha)
}

function calcularTotais (linhas) {
  const totais = {
    autorizados: 0,
    cancelados: 0,
    autorizado: 0,
    contingenciaSemProtocolo: 0,
    outrosSemComprovacao: 0,
    cancelado: 0,
    operacional: 0,
    desonerado: 0,
    geral: 0
  }
  for (const linha of linhas) {
    const kind = statusKind(linha.status)
    const valor = Number(linha.valorTotal) || 0
    totais.geral += valor
    if (kind === 'autorizado') totais.autorizados++
    if (kind === 'cancelado') {
      totais.cancelados++
      totais.cancelado += valor
    }
    if (!entraNoTotal(linha, kind)) continue

    totais.operacional += valor
    totais.desonerado += Number(linha.icmsDesonerado) || 0
    if (linha.protocolo && ['100', '150'].includes(linha.cStat)) {
      totais.autorizado += valor
    } else if (!linha.protocolo && emContingencia(linha)) {
      totais.contingenciaSemProtocolo += valor
    } else {
      totais.outrosSemComprovacao += valor
    }
  }
  return totais
}

function metricasDeValores (totais) {
  return [
    ['Valor autorizado com comprovação no XML', totais.autorizado, true],
    ['Valor em contingência sem protocolo', totais.contingenciaSemProtocolo, true],
    ['Outros valores sem autorização comprovada no XML', totais.outrosSemComprovacao, true],
    ['Valor total cancelado', totais.cancelado, true],
    ['Total operacional do lote', totais.operacional, true],
    ['ICMS desonerado do total operacional', totais.desonerado, true],
    ['Valor final operacional (após desoneração)', totais.operacional - totais.desonerado, true]
  ]
}

// Monta a linha "achatada" que alimenta a aba XMLs, combinando os campos já
// conhecidos do item (banco/pipeline de validação, mais confiáveis) com o
// que só existe dentro do XML (razão social, destinatário, valores
// discriminados, protocolo, ambiente).
// Separa o valor da nota em mercadoria e serviço (taxa de serviço etc.,
// ver lib/xmlFields.js). Notas sem XML legível ficam em branco.
function servicoMercadoria (item) {
  const campos = item.campos ?? extractXmlFields(item.xmlContent)
  return { valorMercadoria: campos?.mercadoria ?? null, valorServico: campos?.servico ?? null }
}

function buildLinha (item) {
  const parsedXml = item.xmlContent
    ? parseXmlDetalhado(Buffer.from(item.xmlContent, 'base64').toString('utf-8'))
    : null

  const cnpjEmitente = parsedXml?.cnpjEmitente ?? ''
  const chave = item.chave ?? parsedXml?.chave ?? ''
  const chaveRelatorio = parsedXml?.tipo === 'inutilizacao'
    ? (item.chaveOriginal || (parsedXml.idOriginal ? `INUT${parsedXml.idOriginal}` : ''))
    : chave
  const dataEmissao = item.dataEmissao ?? parsedXml?.dataEmissao ?? null
  const grupo = tipoDocumentoGrupo(parsedXml)
  const tipoDocumento = tipoDocumentoDisplay(item, parsedXml, grupo)
  const tipoEmissao = toUpperOrEmpty(item.tpEmissao)
  const statusOriginal = toUpperOrEmpty(item.status)
  const retornoInutilizacao = item.inutilizacaoXmls?.retorno
  const protocolo = (retornoInutilizacao
    ? parseXmlDetalhado(Buffer.from(retornoInutilizacao, 'base64').toString('utf8'))?.protocolo
    : parsedXml?.protocolo) ?? ''
  const notaRecuperada = !!item.metodoRecuperacao && !item.nfeAvulsa &&
    (tipoDocumento === 'NF-e' || tipoDocumento === 'NFC-e')
  let status = statusOriginal
  if (parsedXml?.cancelamentoVinculado) {
    status = 'CANCELADA'
  } else if (tipoDocumento === 'INUTILIZAÇÃO' && !statusOriginal) {
    status = 'INUTILIZADA'
  } else if (!statusOriginal || statusKind(statusOriginal) === 'autorizado') {
    if (tipoDocumento !== 'INUTILIZAÇÃO' && tipoEmissao === 'OFFLINE' && protocolo) {
      status = 'AUTORIZADA'
    } else if ((tipoDocumento === 'NFC-e' || notaRecuperada) && EMISSAO_CONTINGENCIA.test(tipoEmissao)) {
      status = 'CONTINGÊNCIA'
    } else if (!statusOriginal && notaRecuperada) {
      status = 'AUTORIZADA'
    }
  }

  return {
    cnpjEmitente,
    razaoSocialEmitente: parsedXml?.razaoSocialEmitente ?? '',
    tipoDocumento,
    tipoGrupo: grupo,
    modelo: parsedXml?.modelo ?? '',
    numero: toNumberOrNull(item.numero) ?? parsedXml?.numero ?? null,
    numeroFinal: parsedXml?.numeroFinal ?? null,
    serie: toNumberOrNull(item.serie) ?? parsedXml?.serie ?? null,
    dataEmissaoRaw: dataEmissao,
    dataAutorizacaoRaw: parsedXml?.dataAutorizacao ?? null,
    chave: chaveRelatorio,
    protocolo,
    status,
    cStat: parsedXml?.cStat ?? '',
    motivo: parsedXml?.xMotivo ?? '',
    cpfCnpjDestinatario: parsedXml?.cnpjDestinatario ?? '',
    nomeDestinatario: parsedXml?.nomeDestinatario ?? '',
    valorTotal: item.valor ?? null,
    ...servicoMercadoria(item),
    valorProdutos: parsedXml?.valorProdutos ?? null,
    valorIcms: parsedXml?.valorIcms ?? null,
    baseIcms: parsedXml?.baseIcms ?? null,
    desconto: parsedXml?.desconto ?? null,
    icmsDesonerado: parsedXml?.icmsDesonerado ?? null,
    frete: parsedXml?.frete ?? null,
    tipoEmissao,
    ambiente: parsedXml?.ambiente === 2 ? 'Homologação' : (parsedXml?.ambiente === 1 ? 'Produção' : ''),
    // Conexão (caixa/computador) pra nota vinda do banco; pasta de apoio pra
    // nota de NF-e avulsa ou recuperada via busca em cascata — é o que
    // identifica, linha a linha, de onde cada XML do lote realmente veio.
    origem: item.conexao ?? item.origem ?? 'Banco de dados',
    nomeArquivo: retornoInutilizacao
      ? `${sanitizeFileName(chave)}-env.xml, ${sanitizeFileName(chave)}-ret.xml`
      : (chave ? `${sanitizeFileName(chave)}.xml` : ''),
    observacoes: item.metodoRecuperacao ?? '',
    _wellFormed: !!parsedXml
  }
}

// Série e número primeiro — é o que a contabilidade confere visualmente, e
// o Excel do cliente trava ao tentar reordenar manualmente por número numa
// planilha grande, então o arquivo já sai pronto nessa ordem, sem precisar
// que ninguém reordene nada depois de abrir.
function compararOrdenacao (a, b) {
  return (
    (Number(a.serie ?? 0) - Number(b.serie ?? 0)) ||
    (Number(a.numero ?? 0) - Number(b.numero ?? 0)) ||
    String(a.cnpjEmitente).localeCompare(String(b.cnpjEmitente)) ||
    a.tipoDocumento.localeCompare(b.tipoDocumento)
  )
}

// Comprime uma lista de números em faixas legíveis, ex.: [105,107,108,109] -> "105, 107-109".
function formatarFaixas (numeros) {
  const ordenados = [...numeros].sort((a, b) => a - b)
  const faixas = []
  let inicio = ordenados[0]
  let fim = ordenados[0]

  for (let i = 1; i <= ordenados.length; i++) {
    const atual = ordenados[i]
    if (atual === fim + 1) {
      fim = atual
      continue
    }
    faixas.push(inicio === fim ? `${inicio}` : `${inicio}-${fim}`)
    inicio = atual
    fim = atual
  }

  return faixas.join(', ')
}

function buildQuebras (linhas) {
  const grupos = new Map()

  for (const linha of linhas) {
    if (linha.serie === null || linha.numero === null) continue
    // Agrupa pelo tipo "real" (modelo fiscal), não pelo rótulo de exibição:
    // um evento de inutilização precisa cair na MESMA sequência NF-e/NFC-e
    // que ele baixou, senão o número aparece preenchido (como inutilização)
    // e faltando (na sequência real) ao mesmo tempo.
    const chave = `${linha.cnpjEmitente}|${linha.tipoGrupo}|${linha.serie}`
    if (!grupos.has(chave)) {
      grupos.set(chave, { cnpjEmitente: linha.cnpjEmitente, tipoDocumento: linha.tipoGrupo, serie: linha.serie, numeros: [] })
    }
    const numeros = grupos.get(chave).numeros
    const ultimo = linha.numeroFinal ?? linha.numero
    for (let numero = linha.numero; numero <= ultimo; numero++) numeros.push(numero)
  }

  const resultado = []
  for (const grupo of grupos.values()) {
    const numeroInicial = Math.min(...grupo.numeros)
    const numeroFinal = Math.max(...grupo.numeros)
    const presentes = new Set(grupo.numeros)
    const faltantes = []
    for (let n = numeroInicial; n <= numeroFinal; n++) {
      if (!presentes.has(n)) faltantes.push(n)
    }

    resultado.push({
      cnpjEmitente: grupo.cnpjEmitente,
      tipoDocumento: grupo.tipoDocumento,
      serie: grupo.serie,
      numeroInicial,
      numeroFinal,
      numeroFaltante: formatarFaixas(faltantes),
      quantidadeQuebras: faltantes.length,
      observacao: faltantes.length === 0 ? 'Sequência completa' : ''
    })
  }

  resultado.sort((a, b) =>
    String(a.cnpjEmitente).localeCompare(String(b.cnpjEmitente)) ||
    a.tipoDocumento.localeCompare(b.tipoDocumento) ||
    (a.serie - b.serie)
  )

  return resultado
}

function autoFitColumns (worksheet, minWidth = 10, maxWidth = 60) {
  worksheet.columns.forEach((column) => {
    let max = minWidth
    column.eachCell({ includeEmpty: false }, (cell) => {
      const len = String(cell.value ?? '').length
      if (len > max) max = len
    })
    column.width = Math.min(max + 2, maxWidth)
  })
}

function styleHeaderRow (worksheet, headers) {
  const headerRow = worksheet.getRow(1)
  headers.forEach((label, i) => {
    const cell = headerRow.getCell(i + 1)
    cell.value = label
    cell.fill = HEADER_FILL
    cell.font = HEADER_FONT
    cell.border = BORDERS
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
  })
  headerRow.height = 22
  worksheet.views = [{ state: 'frozen', ySplit: 1 }]
  worksheet.autoFilter = { from: 'A1', to: `${colLetter(headers.length)}1` }
}

function somaAutorizadas (linhas, campo) {
  const total = linhas
    .filter((l) => statusKind(l.status) === 'autorizado' && typeof l[campo] === 'number')
    .reduce((s, l) => s + l[campo], 0)
  return Math.round(total * 100) / 100
}

function addSheetXmls (workbook, linhas, totais) {
  const sheet = workbook.addWorksheet('XMLs')
  const headers = [
    'CNPJ Emitente', 'Razão Social Emitente', 'Tipo Documento', 'Modelo', 'Número', 'Série',
    'Data Emissão', 'Hora Emissão', 'Data e Hora da Autorização', 'Chave de Acesso', 'Protocolo', 'Status', 'Código Status',
    'Motivo', 'CPF/CNPJ Destinatário', 'Nome Destinatário', 'Valor Total', 'Mercadoria', 'Serviço', 'Valor Produtos',
    'Valor ICMS', 'Base ICMS', 'Desconto', 'ICMS Desonerado (vICMSDeson)', 'Frete', 'Tipo Emissão',
    'Ambiente', 'Origem', 'Nome do Arquivo', 'Observações'
  ]
  styleHeaderRow(sheet, headers)

  const moedaCols = new Set([17, 18, 19, 20, 21, 22, 23, 24, 25])
  // Número e série entram aqui também: uma coluna numérica com célula vazia
  // como texto ('') em vez de célula em branco de verdade cria uma coluna de
  // tipo misto (número + texto), que é causa clássica do Excel se comportar
  // mal — às vezes travando — ao tentar ordenar.
  const numericCols = new Set([5, 6, ...moedaCols])

  linhas.forEach((linha, idx) => {
    const row = sheet.getRow(idx + 2)
    const values = [
      linha.cnpjEmitente, linha.razaoSocialEmitente, linha.tipoDocumento, linha.modelo,
      linha.numero, linha.serie, formatData(linha.dataEmissaoRaw), formatHora(linha.dataEmissaoRaw),
      linha.dataAutorizacaoRaw ? [formatData(linha.dataAutorizacaoRaw), formatHora(linha.dataAutorizacaoRaw)].filter(Boolean).join(' ') : null,
      linha.chave, linha.protocolo, linha.status, linha.cStat, linha.motivo,
      linha.cpfCnpjDestinatario, linha.nomeDestinatario, linha.valorTotal, linha.valorMercadoria, linha.valorServico, linha.valorProdutos,
      linha.valorIcms, linha.baseIcms, linha.desconto, linha.icmsDesonerado, linha.frete,
      linha.tipoEmissao, linha.ambiente, linha.origem, linha.nomeArquivo, linha.observacoes
    ]
    values.forEach((value, i) => {
      const col = i + 1
      const cell = row.getCell(col)
      cell.value = numericCols.has(col) ? (typeof value === 'number' ? value : null) : (value ?? '')
      cell.border = BORDERS
      if (moedaCols.has(col) && typeof value === 'number') cell.numFmt = MOEDA_FMT
    })

    const kind = statusKind(linha.status)
    if (kind) {
      const fill = kind === 'autorizado' ? FILL_AUTORIZADO : kind === 'cancelado' ? FILL_CANCELADO : FILL_REJEITADO
      row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = fill })
    }

  })

  const footerStart = linhas.length + 3
  const footerLabels = [
    ['Quantidade total de documentos', linhas.length],
    ['Documentos com status AUTORIZADA', totais.autorizados],
    ['Total de documentos cancelados', totais.cancelados],
    ...metricasDeValores(totais),
    ['Soma de todos os documentos (inclui canceladas)', totais.geral, true],
    ['Mercadoria (autorizadas)', somaAutorizadas(linhas, 'valorMercadoria'), true],
    ['Serviço (autorizadas)', somaAutorizadas(linhas, 'valorServico'), true]
  ]
  footerLabels.forEach(([label, value, moeda], i) => {
    const row = sheet.getRow(footerStart + i)
    row.getCell(1).value = label
    row.getCell(1).font = { bold: true }
    row.getCell(2).value = value
    if (moeda) row.getCell(2).numFmt = MOEDA_FMT
  })

  autoFitColumns(sheet)
  return sheet
}

function addSheetQuebras (workbook, quebras) {
  const sheet = workbook.addWorksheet('Quebras')
  const headers = [
    'CNPJ Emitente', 'Tipo Documento', 'Série', 'Número Inicial', 'Número Final',
    'Número Faltante', 'Quantidade de Quebras', 'Observação'
  ]
  styleHeaderRow(sheet, headers)

  quebras.forEach((q, idx) => {
    const row = sheet.getRow(idx + 2)
    const values = [
      q.cnpjEmitente, q.tipoDocumento, q.serie, q.numeroInicial, q.numeroFinal,
      q.numeroFaltante, q.quantidadeQuebras, q.observacao
    ]
    values.forEach((value, i) => {
      const cell = row.getCell(i + 1)
      cell.value = value ?? ''
      cell.border = BORDERS
    })
    if (q.quantidadeQuebras > 0) {
      row.eachCell({ includeEmpty: true }, (cell) => { cell.fill = FILL_REJEITADO })
    }
  })

  autoFitColumns(sheet)
  return sheet
}

function addSheetResumo (workbook, linhas, quebras, collectionDate, totais) {
  const sheet = workbook.addWorksheet('Resumo')
  styleHeaderRow(sheet, ['Métrica', 'Valor'])

  const totalValidos = linhas.filter((l) => l._wellFormed).length
  const chaves = linhas.map((l) => l.chave).filter(Boolean)
  const chavesUnicas = new Set(chaves)
  const totalDuplicados = chaves.length - chavesUnicas.size

  const porStatus = new Map()
  const porTipo = new Map()
  const porCnpj = new Map()
  const porOrigem = new Map()
  const series = new Set()

  for (const linha of linhas) {
    const statusLabel = linha.status || 'Não informado'
    porStatus.set(statusLabel, (porStatus.get(statusLabel) ?? 0) + 1)
    porTipo.set(linha.tipoDocumento || 'Não identificado', (porTipo.get(linha.tipoDocumento || 'Não identificado') ?? 0) + 1)
    porCnpj.set(linha.cnpjEmitente || 'Não identificado', (porCnpj.get(linha.cnpjEmitente || 'Não identificado') ?? 0) + 1)
    porOrigem.set(linha.origem || 'Não identificado', (porOrigem.get(linha.origem || 'Não identificado') ?? 0) + 1)
    if (linha.serie !== null) series.add(`${linha.cnpjEmitente}|${linha.serie}`)

  }

  const totalQuebras = quebras.reduce((sum, q) => sum + q.quantidadeQuebras, 0)

  let r = 2
  const metric = (label, value, moeda = false) => {
    const row = sheet.getRow(r++)
    row.getCell(1).value = label
    row.getCell(1).font = { bold: true }
    row.getCell(2).value = value
    if (moeda) row.getCell(2).numFmt = MOEDA_FMT
    row.getCell(1).border = BORDERS
    row.getCell(2).border = BORDERS
  }

  metric('Critério de coleta', collectionDate === 'authorization'
    ? 'Os documentos foram coletados pela data de autorização. Para documentos sem essa data, foi usada a data de emissão.'
    : 'Os documentos foram coletados pela data de emissão.')
  sheet.getCell('B2').alignment = { wrapText: true, vertical: 'middle' }
  sheet.getRow(2).height = 36
  metric('Total de XML lidos', linhas.length)
  metric('Total válidos', totalValidos)
  metric('Total duplicados removidos', totalDuplicados)
  metric('Total de séries', series.size)
  metric('Total de quebras encontradas', totalQuebras)
  for (const valores of metricasDeValores(totais)) metric(...valores)

  r++
  const subTitulo = (texto) => {
    const row = sheet.getRow(r++)
    row.getCell(1).value = texto
    row.getCell(1).font = { bold: true, italic: true }
  }

  subTitulo('Total por status')
  for (const [status, qtd] of porStatus) metric(status, qtd)

  r++
  subTitulo('Total por tipo de documento')
  for (const [tipo, qtd] of porTipo) metric(tipo, qtd)

  r++
  subTitulo('Total por CNPJ emitente')
  for (const [cnpj, qtd] of porCnpj) metric(cnpj, qtd)

  r++
  subTitulo('Total por origem')
  for (const [origem, qtd] of porOrigem) metric(origem, qtd)

  r++
  const obsRow = sheet.getRow(r++)
  obsRow.getCell(1).value = 'Observações gerais'
  obsRow.getCell(1).font = { bold: true }
  const obsTexto = totalQuebras > 0
    ? `${totalQuebras} quebra(s) de sequência numérica identificada(s) — ver aba "Quebras" para detalhes.`
    : 'Nenhuma quebra de sequência numérica identificada no lote analisado.'
  sheet.getRow(r).getCell(1).value = obsTexto

  autoFitColumns(sheet)
  return sheet
}

// Aba "Dashboard": os mesmos números da tela Dashboard Gerencial, em
// tabelas (R$, %, quantidade) com barras de dados do Excel na coluna de R$
// — o ExcelJS não gera gráficos, as barras fazem esse papel.
const BAR_COLOR = 'FF9DC8F7' // azul claro: o valor fica legível por cima da barra
const SECTION_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCE9F8' } }
const KPI_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F6FA' } }
const PCT_FMT = '0.0%'
const INT_FMT = '#,##0'
const QTD_FMT = '#,##0.###'

function addSheetDashboard (workbook, items) {
  const rows = (items ?? []).map((item) => (item.campos ? item : { ...item, campos: extractXmlFields(item.xmlContent) }))
  const d = buildDashboard(rows)
  const sheet = workbook.addWorksheet('Dashboard', { views: [{ showGridLines: false }] })
  sheet.columns = [{ width: 44 }, { width: 18 }, { width: 10 }, { width: 14 }, { width: 16 }]

  let r = 1
  const title = sheet.getRow(r++)
  title.getCell(1).value = 'Dashboard Gerencial'
  title.getCell(1).font = { bold: true, size: 16, color: { argb: 'FF1F4E78' } }
  const dias = d.porDia.map((p) => p.title)
  if (dias.length) {
    sheet.getRow(r++).getCell(1).value = `Período das vendas: ${dias[0]} a ${dias.at(-1)}`
  }
  sheet.getRow(r++).getCell(1).value = 'Notas autorizadas do lote; canceladas e inutilizadas ficam de fora. ' +
    'Valores por item já descontam o desconto do item; pagamentos já descontam o troco.'
  sheet.getRow(r - 1).getCell(1).font = { italic: true, color: { argb: 'FF666666' } }
  r++

  // Indicadores
  const k = d.kpi
  const kpis = [
    ['Faturamento', k.faturamento, MOEDA_FMT],
    ['Mercadoria', k.mercadoria, MOEDA_FMT],
    ['Serviço (taxa de serviço etc.)', k.servico, MOEDA_FMT],
    ['Vendas', k.vendas, INT_FMT],
    ['Ticket médio', k.ticketMedio, MOEDA_FMT],
    ['Itens vendidos', k.itens, QTD_FMT],
    ['Descontos', k.descontos, MOEDA_FMT],
    ['Tributos aproximados (Lei 12.741)', k.tributos, MOEDA_FMT],
    ['Canceladas (quantidade)', k.canceladas, INT_FMT],
    ['Canceladas (valor)', k.valorCanceladas, MOEDA_FMT]
  ]
  const section = (text) => {
    const row = sheet.getRow(r++)
    for (let c = 1; c <= 5; c++) row.getCell(c).fill = SECTION_FILL
    row.getCell(1).value = text
    row.getCell(1).font = { bold: true, size: 12, color: { argb: 'FF1F4E78' } }
    row.height = 20
  }
  section('Indicadores')
  for (const [label, value, fmt] of kpis) {
    const row = sheet.getRow(r++)
    row.getCell(1).value = label
    row.getCell(1).fill = KPI_FILL
    row.getCell(1).border = BORDERS
    row.getCell(2).value = Number((value ?? 0).toFixed(2))
    row.getCell(2).numFmt = fmt
    row.getCell(2).font = { bold: true }
    row.getCell(2).border = BORDERS
  }
  r++

  // Tabela com cabeçalho, total e barra de dados na coluna de R$.
  // `extra`: quinta coluna opcional { label, fmt, value(item) }.
  const table = (titulo, firstHeader, items, qtdHeader, qtdFmt = INT_FMT, extra = null) => {
    section(titulo)
    const headers = [firstHeader, 'Valor (R$)', '%', qtdHeader, ...(extra ? [extra.label] : [])]
    const head = sheet.getRow(r++)
    headers.forEach((h, i) => {
      const cell = head.getCell(i + 1)
      cell.value = h
      cell.fill = HEADER_FILL
      cell.font = HEADER_FONT
      cell.border = BORDERS
      cell.alignment = { horizontal: i === 0 ? 'left' : 'center' }
    })
    if (!items.length) {
      sheet.getRow(r++).getCell(1).value = 'Sem dados no período.'
      r++
      return
    }
    const total = items.reduce((s, i) => s + i.value, 0)
    const first = r
    for (const item of items) {
      const row = sheet.getRow(r++)
      row.getCell(1).value = item.title ?? item.label
      row.getCell(2).value = Number(item.value.toFixed(2))
      row.getCell(2).numFmt = MOEDA_FMT
      row.getCell(3).value = total ? item.value / total : 0
      row.getCell(3).numFmt = PCT_FMT
      row.getCell(4).value = item.count
      row.getCell(4).numFmt = qtdFmt
      if (extra) {
        row.getCell(5).value = extra.value(item)
        row.getCell(5).numFmt = extra.fmt
      }
      for (let c = 1; c <= headers.length; c++) row.getCell(c).border = BORDERS
    }
    const last = r - 1
    const tot = sheet.getRow(r++)
    tot.getCell(1).value = 'Total'
    tot.getCell(2).value = { formula: `SUM(B${first}:B${last})`, result: Number(total.toFixed(2)) }
    tot.getCell(2).numFmt = MOEDA_FMT
    tot.getCell(3).value = 1
    tot.getCell(3).numFmt = PCT_FMT
    const qtdTotal = items.reduce((s, i) => s + i.count, 0)
    tot.getCell(4).value = { formula: `SUM(D${first}:D${last})`, result: qtdTotal }
    tot.getCell(4).numFmt = qtdFmt
    for (let c = 1; c <= headers.length; c++) {
      tot.getCell(c).font = { bold: true }
      tot.getCell(c).border = BORDERS
    }
    sheet.addConditionalFormatting({
      ref: `B${first}:B${last}`,
      rules: [{
        type: 'dataBar',
        gradient: false,
        minLength: 0,
        maxLength: 100,
        cfvo: [{ type: 'num', value: 0 }, { type: 'max' }],
        color: { argb: BAR_COLOR }
      }]
    })
    r++
  }

  const ticket = { label: 'Ticket médio', fmt: MOEDA_FMT, value: (i) => (i.count ? Number((i.value / i.count).toFixed(2)) : 0) }
  table('Formas de pagamento', 'Forma de pagamento', d.pagamento, 'Pagamentos')
  table('Faturamento diário', 'Dia', d.porDia, 'Vendas', INT_FMT, ticket)
  table('Faturamento horário', 'Hora', d.porHora, 'Vendas', INT_FMT, ticket)
  table('Dia da semana', 'Dia da semana', d.semana, 'Vendas', INT_FMT, ticket)
  table('Caixas', 'Caixa / conexão', d.caixa, 'Vendas', INT_FMT, ticket)
  table('CFOP', 'CFOP', d.cfop, 'Unidades', QTD_FMT)
  table('NCM', 'NCM', d.ncm, 'Unidades', QTD_FMT)
  table('Produtos mais vendidos', 'Produto', d.produto, 'Unidades', QTD_FMT)

  return sheet
}

export async function buildLogWorkbookBuffer (items, collectionDate) {
  const linhas = (items ?? []).map(buildLinha).sort(compararOrdenacao)
  const quebras = buildQuebras(linhas)
  const totais = calcularTotais(linhas)

  const workbook = new (getExcelJS().Workbook)()
  workbook.creator = 'TOTVS Food Xml'
  workbook.created = new Date()

  addSheetXmls(workbook, linhas, totais)
  addSheetQuebras(workbook, quebras)
  addSheetResumo(workbook, linhas, quebras, collectionDate, totais)
  addSheetDashboard(workbook, items)

  return workbook.xlsx.writeBuffer()
}
