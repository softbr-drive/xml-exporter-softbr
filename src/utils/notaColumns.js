// Catálogo das colunas da listagem de notas (tela inicial).
// A tabela, a tela "Personalizar colunas", os totalizadores e a exportação
// (Excel, CSV e PDF) usam esta mesma lista. Os dados vêm de cada linha da
// consulta (banco/acervo/pasta) e de `row.campos`, lido do XML
// (src-electron/lib/xmlFields.js). Campo que não existe fica em branco.

// ---------- formatação (padrão brasileiro) ----------
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export function formatCurrency (value) {
  return moeda.format(Number(value) || 0)
}

// CPF/CNPJ com máscara (CNPJ alfanumérico também).
export function formatDocumento (value) {
  const d = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  return d
}

// Texto em maiúsculas do banco (AUTORIZADA, NORMAL...) com inicial maiúscula.
const SIGLAS = new Set(['PIX', 'XML', 'NF-E', 'NFC-E', 'ICMS', 'ST', 'FCP', 'IPI', 'ISS', 'CNPJ', 'CPF', 'SEFAZ', 'EPEC'])
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'ao', 'para', 'com', 'por', 'a', 'o'])
export function titulo (value) {
  if (typeof value !== 'string' || !value.trim()) return value
  return value.toLowerCase().split(/(\s+|\/|-)/).map((parte, i) => {
    if (!parte.trim() || parte === '/' || parte === '-') return parte
    if (SIGLAS.has(parte.toUpperCase())) return parte.toUpperCase()
    if (i > 0 && MINUSCULAS.has(parte)) return parte
    return parte.charAt(0).toUpperCase() + parte.slice(1)
  }).join('')
}

// Data/hora do banco (Date com o horário gravado nos campos UTC) ou texto ISO,
// mostrada como foi gravada, sem converter pro fuso da máquina.
function partesBanco (value) {
  if (!value) return null
  if (value instanceof Date && Number.isNaN(value.getTime())) return null
  const text = value instanceof Date ? value.toISOString() : String(value)
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}:\d{2}))?/)
  if (!m) return null
  return { iso: `${m[1]}-${m[2]}-${m[3]}`, data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4] ?? '' }
}
const brParaIso = (d) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d ?? '') ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : '')

// ---------- regras ----------

// Situação fiscal: banco + XML (protocolo e eventos homologados).
// Contingência autorizada depois = Autorizada (a contingência fica no Tipo
// de Emissão). Sem protocolo não vira "Rejeitada": fica Pendente.
export function situacaoFiscal (row) {
  const banco = String(row?.status ?? '').toLowerCase()
  if (banco.includes('inutiliz')) return 'Inutilizada'
  const xml = row?.campos?.situacaoXml
  if (xml === 'Cancelada' || banco.includes('cancel')) return 'Cancelada'
  if (xml) return xml
  if (banco.includes('autoriz')) return 'Autorizada'
  if (banco.includes('deneg')) return 'Denegada'
  if (banco.includes('rejeit')) return 'Rejeitada'
  return 'Pendente'
}

export function emContingencia (row) {
  if (row?.campos) return !!row.campos.contingencia
  return /conting|epec|off/i.test(String(row?.tpEmissao ?? ''))
}

function modeloCodigo (row) {
  const doXml = row?.campos?.modeloCodigo
  if (doXml) return doXml
  const mod = String(row?.chave ?? '').replace(/\D/g, '').slice(20, 22)
  return mod === '55' || mod === '65' ? mod : ''
}

export const valorTotal = (row) => row?.campos?.valorNota ?? (row?.valor != null ? Number(row.valor) : null)

const nomeArquivo = (caminho) => String(caminho ?? '').split(/[\\/]/).pop()
function dataHoraLocal (iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

// ---------- catálogo ----------
// type: text | money | number. sortKey: valor usado para ordenar (datas).
const c = (key) => (row) => row?.campos?.[key] ?? ''
const money = (key) => (row) => row?.campos?.[key] ?? null

export const NOTA_COLUMNS = [
  { name: 'situacao', label: 'Situação Fiscal', value: situacaoFiscal, width: 120 },
  {
    name: 'dataEmissao',
    label: 'Data de Emissão',
    value: (row) => row.campos?.dataEmissao || partesBanco(row.dataEmissao)?.data || '',
    sortKey: (row) => (brParaIso(row.campos?.dataEmissao) || partesBanco(row.dataEmissao)?.iso || '') + ' ' +
      (row.campos?.horaEmissao || partesBanco(row.dataEmissao)?.hora || ''),
    width: 110
  },
  { name: 'horaEmissao', label: 'Hora de Emissão', value: (row) => row.campos?.horaEmissao || partesBanco(row.dataEmissao)?.hora || '', width: 100 },
  { name: 'modelo', label: 'Modelo', value: modeloCodigo, width: 75 },
  {
    name: 'tipoDocumento',
    label: 'Tipo de Documento',
    value: (row) => ({ 65: 'NFC-e', 55: 'NF-e' })[modeloCodigo(row)] ?? '',
    width: 135
  },
  { name: 'serie', label: 'Série', value: (row) => row.serie ?? '', type: 'number', align: 'left', width: 65 },
  { name: 'numero', label: 'Número', value: (row) => row.numero ?? '', type: 'number', align: 'left', width: 85 },
  { name: 'tpEmissao', label: 'Tipo de Emissão', value: (row) => row.campos?.tipoEmissao || titulo(String(row.tpEmissao ?? '')) || '', width: 150 },
  { name: 'naturezaOperacao', label: 'Natureza da Operação', value: c('naturezaOperacao'), width: 170 },
  { name: 'tipoOperacao', label: 'Tipo de Operação', value: c('tipoOperacao'), width: 110 },
  { name: 'ambiente', label: 'Ambiente', value: c('ambiente'), width: 110 },
  { name: 'finalidade', label: 'Finalidade', value: c('finalidade'), width: 110 },
  { name: 'emitenteCnpj', label: 'CNPJ Emitente', value: c('emitenteCnpj'), format: formatDocumento, width: 150 },
  { name: 'emitenteRazao', label: 'Razão Social', value: c('emitenteRazao'), width: 200 },
  { name: 'emitenteFantasia', label: 'Nome Fantasia', value: c('emitenteFantasia'), width: 160 },
  { name: 'emitenteIe', label: 'Inscrição Estadual', value: c('emitenteIe'), width: 130 },
  { name: 'regimeTributario', label: 'Regime Tributário', value: c('regimeTributario'), width: 150 },
  { name: 'municipio', label: 'Município', value: c('municipio'), width: 130 },
  { name: 'uf', label: 'UF', value: c('uf'), width: 55 },
  { name: 'clienteDocumento', label: 'CPF/CNPJ Destinatário', value: c('clienteDocumento'), format: formatDocumento, width: 160 },
  { name: 'clienteNome', label: 'Nome Destinatário', value: c('clienteNome'), width: 180 },
  { name: 'qtdItens', label: 'Quantidade de Itens', value: (row) => row.campos?.qtdItens ?? null, type: 'number', width: 100 },
  { name: 'valorBruto', label: 'Valor Bruto', value: (row) => row.campos?.valorBruto ?? valorTotal(row), type: 'money', width: 115 },
  { name: 'valorProdutos', label: 'Valor dos Produtos', value: money('valorProdutos'), type: 'money', width: 120 },
  { name: 'desconto', label: 'Desconto', value: money('desconto'), type: 'money', width: 105 },
  { name: 'acrescimo', label: 'Acréscimo', value: money('acrescimo'), type: 'money', width: 105 },
  { name: 'frete', label: 'Frete', value: money('frete'), type: 'money', width: 100 },
  { name: 'valorTotal', label: 'Valor Total', value: valorTotal, type: 'money', width: 115 },
  { name: 'formasPagamento', label: 'Forma de Pagamento', value: c('formasPagamento'), width: 170 },
  { name: 'valorPago', label: 'Valor Pago', value: money('totalPago'), type: 'money', width: 115 },
  { name: 'troco', label: 'Troco', value: money('troco'), type: 'money', width: 95 },
  { name: 'icms', label: 'ICMS', value: money('icms'), type: 'money', width: 100 },
  { name: 'icmsSt', label: 'ICMS ST', value: money('icmsSt'), type: 'money', width: 100 },
  { name: 'pis', label: 'PIS', value: money('pis'), type: 'money', width: 100 },
  { name: 'cofins', label: 'COFINS', value: money('cofins'), type: 'money', width: 100 },
  { name: 'ipi', label: 'IPI', value: money('ipi'), type: 'money', width: 100 },
  { name: 'ibsUf', label: 'IBS Estadual', value: money('ibsUf'), type: 'money', width: 105 },
  { name: 'ibsMun', label: 'IBS Municipal', value: money('ibsMun'), type: 'money', width: 110 },
  { name: 'ibs', label: 'IBS Total', value: money('ibs'), type: 'money', width: 100 },
  { name: 'cbs', label: 'CBS', value: money('cbs'), type: 'money', width: 100 },
  { name: 'tributosAproximados', label: 'Tributos Aproximados', value: money('tributosAproximados'), type: 'money', width: 125 },
  { name: 'codigoRetorno', label: 'Código SEFAZ', value: c('codigoRetorno'), width: 95 },
  { name: 'motivoRetorno', label: 'Motivo do Retorno', value: c('motivoRetorno'), width: 220 },
  { name: 'protocolo', label: 'Protocolo de Autorização', value: c('protocolo'), width: 150 },
  {
    name: 'dataAutorizacao',
    label: 'Data de Autorização',
    value: c('dataAutorizacaoData'),
    sortKey: (row) => brParaIso(row.campos?.dataAutorizacaoData) + ' ' + (row.campos?.horaAutorizacao ?? ''),
    width: 120
  },
  { name: 'horaAutorizacao', label: 'Hora de Autorização', value: c('horaAutorizacao'), width: 110 },
  { name: 'tempoAutorizacao', label: 'Tempo de Autorização', value: c('tempoAutorizacao'), width: 120 },
  { name: 'chave', label: 'Chave de Acesso', value: (row) => String(row.chave ?? ''), width: 330 },
  { name: 'numeroPedido', label: 'Número do Pedido', value: c('numeroPedido'), width: 110 },
  { name: 'aplicativoEmissor', label: 'Aplicativo Emissor', value: c('aplicativoEmissor'), width: 140 },
  { name: 'versaoSistema', label: 'Versão do Sistema', value: c('versaoSistema'), width: 150 },
  { name: 'nomeArquivo', label: 'Nome do Arquivo', value: (row) => nomeArquivo(row.arquivo), width: 200 },
  { name: 'caminhoArquivo', label: 'Caminho do Arquivo', value: (row) => String(row.arquivo ?? ''), width: 280 },
  { name: 'dataColeta', label: 'Data da Coleta', value: (row) => dataHoraLocal(row.coletadoEm), sortKey: (row) => row.coletadoEm ?? '', width: 130 },
  // Outras informações que o app já mostrava.
  { name: 'conexao', label: 'Conexão', value: (row) => row.conexao ?? '', width: 110 },
  { name: 'xmlStatus', label: 'Xml Status', value: (row) => titulo(String(row.xmlStatus ?? '')) || '', width: 100 },
  { name: 'mercadoria', label: 'Mercadoria', value: money('mercadoria'), type: 'money', width: 110 },
  { name: 'servico', label: 'Serviço', value: money('servico'), type: 'money', width: 100 },
  { name: 'cfops', label: 'CFOP', value: c('cfops'), width: 100 },
  { name: 'ncms', label: 'NCM', value: c('ncms'), width: 140 },
  { name: 'seguro', label: 'Seguro', value: money('seguro'), type: 'money', width: 100 },
  { name: 'baseIcms', label: 'Base ICMS', value: money('baseIcms'), type: 'money', width: 105 },
  { name: 'baseIcmsSt', label: 'Base ICMS ST', value: money('baseIcmsSt'), type: 'money', width: 110 },
  { name: 'icmsDesonerado', label: 'ICMS Desonerado', value: money('icmsDesonerado'), type: 'money', width: 120 },
  { name: 'fcp', label: 'FCP', value: money('fcp'), type: 'money', width: 95 },
  { name: 'fcpSt', label: 'FCP ST', value: money('fcpSt'), type: 'money', width: 95 },
  { name: 'ii', label: 'Imposto de Importação', value: money('ii'), type: 'money', width: 130 },
  { name: 'ipiDevolvido', label: 'IPI Devolvido', value: money('ipiDevolvido'), type: 'money', width: 110 },
  { name: 'valorServicosIss', label: 'Serviços (ISSQN)', value: money('valorServicosIss'), type: 'money', width: 120 },
  { name: 'iss', label: 'ISS', value: money('iss'), type: 'money', width: 95 },
  { name: 'presenca', label: 'Presença', value: c('presenca'), width: 140 },
  { name: 'consumidorFinal', label: 'Consumidor Final', value: c('consumidorFinal'), width: 110 },
  { name: 'modalidadeFrete', label: 'Modalidade Frete', value: c('modalidadeFrete'), width: 130 },
  { name: 'clienteEmail', label: 'E-mail Destinatário', value: c('clienteEmail'), width: 180 },
  { name: 'informacoesAdicionais', label: 'Informações Adicionais', value: c('informacoesAdicionais'), width: 300 }
]

export const COLUMN_MAP = Object.fromEntries(NOTA_COLUMNS.map((col) => [col.name, col]))

// Visíveis ao abrir, nesta ordem: o essencial, pra tela ficar leve. As
// demais (CNPJ, fantasia, destinatário, valor bruto/pago, código SEFAZ,
// protocolo...) ficam em "Personalizar colunas".
export const DEFAULT_VISIBLE = [
  'situacao', 'dataEmissao', 'horaEmissao', 'modelo', 'tipoDocumento', 'serie', 'numero',
  'tpEmissao', 'desconto', 'acrescimo', 'valorTotal', 'formasPagamento', 'chave'
]

// Texto da célula (tela, filtro e exportação usam o mesmo).
export function displayValue (col, row) {
  const raw = col.value(row)
  if (raw === null || raw === undefined || raw === '') return ''
  if (col.type === 'money') return formatCurrency(raw)
  if (col.format) return col.format(raw)
  return String(raw)
}

export function sortValue (col, row) {
  if (col.sortKey) return col.sortKey(row)
  const raw = col.value(row)
  if (col.type === 'money' || col.type === 'number') {
    const n = Number(raw)
    return raw === null || raw === '' || !Number.isFinite(n) ? null : n
  }
  return raw == null ? '' : String(raw)
}

export function compareValues (a, b) {
  if (a === b) return 0
  if (a === null || a === '') return 1
  if (b === null || b === '') return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b), 'pt-BR', { numeric: true })
}

// ---------- preferências (salvas neste computador) ----------
const PREFS_KEY = 'notas.colunas.v3'
export function defaultPrefs () {
  const resto = NOTA_COLUMNS.map((col) => col.name).filter((n) => !DEFAULT_VISIBLE.includes(n))
  return {
    order: [...DEFAULT_VISIBLE, ...resto],
    visible: [...DEFAULT_VISIBLE],
    widths: {},
    pinned: [],
    sort: { by: 'dataEmissao', desc: true },
    filters: {}
  }
}

export function loadPrefs () {
  const base = defaultPrefs()
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return base
    const known = new Set(NOTA_COLUMNS.map((col) => col.name))
    const order = (Array.isArray(saved.order) ? saved.order : []).filter((n) => known.has(n))
    // Coluna nova (versão mais nova do app) entra no fim, escondida.
    for (const n of base.order) if (!order.includes(n)) order.push(n)
    return {
      order,
      visible: (Array.isArray(saved.visible) ? saved.visible : base.visible).filter((n) => known.has(n)),
      widths: saved.widths && typeof saved.widths === 'object' ? saved.widths : {},
      pinned: (Array.isArray(saved.pinned) ? saved.pinned : []).filter((n) => known.has(n)),
      sort: saved.sort && known.has(saved.sort.by) ? saved.sort : base.sort,
      filters: saved.filters && typeof saved.filters === 'object' ? saved.filters : {}
    }
  } catch {
    return base
  }
}

export function savePrefs (prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* sem armazenamento */ }
}

export const widthOf = (prefs, name) => Number(prefs.widths?.[name]) || COLUMN_MAP[name]?.width || 120

// Colunas na ordem da tela: fixadas primeiro, depois as demais visíveis.
export function orderedVisible (prefs) {
  const vis = prefs.order.filter((n) => prefs.visible.includes(n))
  return [...vis.filter((n) => prefs.pinned.includes(n)), ...vis.filter((n) => !prefs.pinned.includes(n))]
}

// ---------- totalizadores ----------
// Só nota autorizada entra no faturamento; cancelada, rejeitada, denegada,
// inutilizada e pendente ficam de fora.
const IMPOSTOS = [
  ['icms', 'ICMS'], ['icmsSt', 'ICMS ST'], ['pis', 'PIS'], ['cofins', 'COFINS'],
  ['ipi', 'IPI'], ['ibs', 'IBS'], ['cbs', 'CBS']
]
export function totalizar (rows) {
  const t = {
    documentos: 0, autorizados: 0, cancelados: 0, inutilizadas: 0, contingencia: 0, pendentes: 0,
    valorAutorizado: 0, valorCancelado: 0, descontos: 0,
    impostos: Object.fromEntries(IMPOSTOS.map(([k]) => [k, 0]))
  }
  for (const row of rows) {
    const s = situacaoFiscal(row)
    if (s === 'Inutilizada') { t.inutilizadas++; continue }
    t.documentos++
    if (emContingencia(row)) t.contingencia++
    if (s === 'Cancelada') { t.cancelados++; t.valorCancelado += Number(valorTotal(row)) || 0; continue }
    if (s === 'Pendente') { t.pendentes++; continue }
    if (s !== 'Autorizada') continue
    t.autorizados++
    t.valorAutorizado += Number(valorTotal(row)) || 0
    t.descontos += Number(row.campos?.desconto) || 0
    for (const [k] of IMPOSTOS) t.impostos[k] += Number(row.campos?.[k]) || 0
  }
  t.impostosLista = IMPOSTOS.map(([k, label]) => ({ label, valor: Math.round(t.impostos[k] * 100) / 100 }))
  return t
}

// Uma linha por documento: a mesma chave vinda de mais de uma fonte aparece
// uma vez só, preferindo o XML com protocolo de autorização.
function pontos (row) {
  return (row.campos?.protocolo ? 2 : 0) + (row.xmlContent ? 1 : 0)
}
export function semDuplicadas (rows) {
  const porChave = new Map()
  const out = []
  for (const row of rows) {
    const chave = String(row.chave ?? '').trim()
    if (!chave) { out.push(row); continue }
    const i = porChave.get(chave)
    if (i === undefined) { porChave.set(chave, out.length); out.push(row); continue }
    if (pontos(row) > pontos(out[i])) out[i] = row
  }
  return out
}
