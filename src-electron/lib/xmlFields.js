import { XMLParser } from 'fast-xml-parser'

// Campos extras de cada nota, lidos do próprio XML, para as colunas
// opcionais da tabela (clique direito no cabeçalho) e, depois, o dashboard.
// Tudo vem num objeto plano `campos` em cada linha da consulta.

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  trimValues: true,
  // Mantém texto (chave, CNPJ, NCM com zero à esquerda); números são
  // convertidos explicitamente abaixo.
  parseTagValue: false,
  isArray: (name) => name === 'det' || name === 'detPag'
})

// Tabela de meios de pagamento (tPag) da NF-e/NFC-e.
export const FORMAS_PAGAMENTO = {
  '01': 'Dinheiro',
  '02': 'Cheque',
  '03': 'Cartão de Crédito',
  '04': 'Cartão de Débito',
  '05': 'Crédito Loja',
  10: 'Vale Alimentação',
  11: 'Vale Refeição',
  12: 'Vale Presente',
  13: 'Vale Combustível',
  15: 'Boleto',
  16: 'Depósito',
  17: 'PIX',
  18: 'Transferência / Carteira Digital',
  19: 'Fidelidade / Cashback',
  20: 'PIX (Estático)',
  21: 'Crédito em Loja (Devolução)',
  22: 'Pagamento Eletrônico Não Informado',
  90: 'Sem Pagamento',
  99: 'Outros'
}

// Códigos do XML traduzidos para texto (colunas opcionais).
const FINALIDADE = { 1: 'Normal', 2: 'Complementar', 3: 'Ajuste', 4: 'Devolução' }
const PRESENCA = {
  0: 'Não se Aplica', 1: 'Presencial', 2: 'Internet', 3: 'Teleatendimento',
  4: 'Entrega em Domicílio', 5: 'Presencial Fora do Estabelecimento', 9: 'Outros'
}
const TIPO_EMISSAO = {
  1: 'Normal', 2: 'Contingência FS-IA', 3: 'Contingência SCAN', 4: 'Contingência EPEC',
  5: 'Contingência FS-DA', 6: 'Contingência SVC-AN', 7: 'Contingência SVC-RS', 9: 'Contingência Off-line'
}
const REGIME = { 1: 'Simples Nacional', 2: 'Simples Nacional - Excesso de Sublimite', 3: 'Regime Normal', 4: 'MEI' }
const MOD_FRETE = { 0: 'Emitente', 1: 'Destinatário', 2: 'Terceiros', 3: 'Próprio Remetente', 4: 'Próprio Destinatário', 9: 'Sem Frete' }

// Modelo fiscal como aparece na tabela: "65 NFCe", "55 NFe".
export function nomeModelo (mod) {
  const m = String(mod ?? '').trim()
  return m === '65' ? '65 NFCe' : m === '55' ? '55 NFe' : m
}

// Tipo de emissão (tpEmis) por extenso; contingência fica identificada aqui.
export function nomeTipoEmissao (tpEmis) {
  const t = String(tpEmis ?? '').trim()
  return TIPO_EMISSAO[t] ?? t
}

// Número do pedido e aplicativo emissor escritos no texto livre (infCpl).
// Cada emissor escreve de um jeito; pega os padrões mais comuns
// ("Pedido: 123", "Pedido nº 123", "Comanda 45", "Mesa 3" fica de fora).
function extrairDoInfCpl (texto) {
  const t = String(texto ?? '')
  const pedido = t.match(/\b(?:pedido|comanda|venda|ordem)\s*(?:n[º°o.]*|numero|número)?\s*[:#-]?\s*([A-Z0-9][A-Z0-9./-]{0,19})/i)
  const app = t.match(/\b(?:emitid[oa]\s+(?:pelo|por|no)|sistema|software|aplicativo|app)\s*[:-]?\s*([^;|\n]{2,40}?)(?=\s*(?:[;|\n]|vers[aã]o|v\d|$))/i)
  return { numeroPedido: pedido ? pedido[1] : '', aplicativoEmissor: app ? app[1].trim() : '' }
}

// Data e hora como gravadas no XML (horário local do emissor, sem converter
// pro fuso da máquina) e o instante absoluto (com o offset) para cálculos.
function partesDataHora (texto) {
  const m = String(texto ?? '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})/)
  if (!m) return { data: '', hora: '', instante: null }
  const t = Date.parse(texto)
  return { data: `${m[3]}/${m[2]}/${m[1]}`, hora: m[4], instante: Number.isNaN(t) ? null : t }
}

function duracao (ms) {
  if (ms == null || ms < 0) return ''
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const min = Math.floor(s / 60)
  if (min < 60) return `${min}min ${s % 60}s`
  const h = Math.floor(min / 60)
  if (h < 48) return `${h}h ${min % 60}min`
  return `${Math.floor(h / 24)}d ${h % 24}h`
}

// Situação pelo XML: protocolo e eventos homologados (cancelamento).
// '' = o XML não diz (fica a situação do banco).
function situacaoPeloXml (xml, cStatProt) {
  const cancelEvento = /<tpEvento>\s*110111\s*<\/tpEvento>/.test(xml) &&
    /<cStat>\s*(135|136|155)\s*<\/cStat>/.test(xml)
  if (cancelEvento || cStatProt === '101' || cStatProt === '151' || cStatProt === '135') return 'Cancelada'
  if (cStatProt === '100' || cStatProt === '150') return 'Autorizada'
  if (['110', '205', '301', '302', '303'].includes(cStatProt)) return 'Denegada'
  if (cStatProt) return 'Rejeitada'
  return ''
}

export function nomeFormaPagamento (tPag) {
  const codigo = String(tPag ?? '').padStart(2, '0')
  return FORMAS_PAGAMENTO[codigo] ?? FORMAS_PAGAMENTO[Number(codigo)] ?? (codigo ? `Código ${codigo}` : '')
}

function find (node, tag) {
  if (node == null || typeof node !== 'object') return undefined
  if (Object.hasOwn(node, tag)) return node[tag]
  for (const value of Object.values(node)) {
    const items = Array.isArray(value) ? value : [value]
    for (const item of items) {
      const found = find(item, tag)
      if (found !== undefined) return found
    }
  }
  return undefined
}

// O que conta como SERVIÇO (e não mercadoria) numa nota de restaurante: o
// campo "outras despesas" (vOutro), onde os PDVs costumam lançar a taxa de
// serviço, mais os itens de serviço — com ISSQN, CFOP de serviço (x933) ou
// descrição de taxa de serviço/gorjeta/couvert. Ajustar quando houver um
// XML real do TOTVS Chef com taxa de serviço.
const SERVICO_DESCRICAO = /taxa\s*(de\s*)?servi[cç]o|^\s*servi[cç]o|gorjeta|couvert|comiss[aã]o\s*(do\s*)?gar[cç]om/i
const CFOP_SERVICO = new Set(['5933', '6933', '7933'])
function itemDeServico (det) {
  return !!det.imposto?.ISSQN || CFOP_SERVICO.has(String(det.prod?.CFOP ?? '')) ||
    SERVICO_DESCRICAO.test(String(det.prod?.xProd ?? ''))
}

const num = (v) => {
  if (v === undefined || v === null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const txt = (v) => (v === undefined || v === null ? '' : String(v))
const distinct = (values) => [...new Set(values.filter(Boolean))]

// `base64` é o conteúdo da coluna XmlContent64. Devolve null se não houver
// XML ou ele não for de NF-e/NFC-e.
export function extractXmlFields (base64) {
  if (!base64) return null
  let parsed
  let xml
  try {
    xml = Buffer.from(String(base64), 'base64').toString('utf-8')
    parsed = parser.parse(xml)
  } catch {
    return null
  }
  const inf = find(parsed, 'infNFe')
  if (!inf) return null

  const ide = inf.ide ?? {}
  const dest = inf.dest ?? {}
  const tot = inf.total?.ICMSTot ?? {}
  const prot = find(parsed, 'infProt') ?? {}
  const itens = inf.det ?? []
  const pagamentos = (inf.pag?.detPag ?? []).map((p) => ({
    codigo: String(p.tPag ?? '').padStart(2, '0'),
    forma: nomeFormaPagamento(p.tPag),
    valor: num(p.vPag) ?? 0
  }))

  // Agregados compactos por nota, para o dashboard (somados na tela):
  // pag:  [[forma de pagamento, valor líquido], ...]  (troco descontado)
  // cfop/ncm/prod: { chave: [valor, quantidade] }
  const troco = num(inf.pag?.vTroco) ?? 0
  const pag = pagamentos.map((p) => [p.codigo, p.valor])
  if (troco > 0 && pag.length) {
    // O troco sai do dinheiro; sem dinheiro, do maior pagamento.
    const alvo = pag.find((p) => p[0] === '01') ?? pag.reduce((a, b) => (b[1] > a[1] ? b : a))
    alvo[1] = Math.max(0, alvo[1] - troco)
  }
  const somar = (mapa, chave, valor, qtd) => {
    if (!chave) return
    const atual = mapa[chave] ?? (mapa[chave] = [0, 0])
    atual[0] += valor
    atual[1] += qtd
  }
  const cfop = {}
  const ncm = {}
  const prod = {}
  let servicoItens = 0
  for (const d of itens) {
    if (itemDeServico(d)) servicoItens += (num(d.prod?.vProd) ?? 0) - (num(d.prod?.vDesc) ?? 0)
    const valor = (num(d.prod?.vProd) ?? 0) - (num(d.prod?.vDesc) ?? 0)
    const qtd = num(d.prod?.qCom) ?? 0
    somar(cfop, txt(d.prod?.CFOP), valor, qtd)
    somar(ncm, txt(d.prod?.NCM), valor, qtd)
    somar(prod, txt(d.prod?.xProd).slice(0, 60), valor, qtd)
  }

  const valorNota = num(tot.vNF) ?? 0
  const servico = Math.round((servicoItens + (num(tot.vOutro) ?? 0)) * 100) / 100
  const mercadoria = Math.round(Math.max(0, valorNota - servico) * 100) / 100

  const emit = inf.emit ?? {}
  const enderEmit = emit.enderEmit ?? {}
  const ibsCbs = inf.total?.IBSCBSTot ?? {}
  const emissao = partesDataHora(txt(ide.dhEmi))
  const autorizacao = partesDataHora(txt(prot.dhRecbto))
  const infCpl = txt(inf.infAdic?.infCpl)
  const doInfCpl = extrairDoInfCpl(infCpl)
  return {
    // Emitente (a própria empresa): preenche a tela Empresa sozinho.
    emitenteCnpj: txt(emit.CNPJ || emit.CPF).toUpperCase(),
    emitenteRazao: txt(emit.xNome),
    emitenteFantasia: txt(emit.xFant),
    servico,
    mercadoria,
    pag: pag.map(([codigo, valor]) => [nomeFormaPagamento(codigo), valor]),
    cfop,
    ncm,
    prod,
    modelo: nomeModelo(txt(ide.mod)),
    modeloCodigo: txt(ide.mod),
    tipoDocumento: txt(ide.mod) === '65' ? 'NFC-e' : txt(ide.mod) === '55' ? 'NF-e' : '',
    situacaoXml: situacaoPeloXml(xml, txt(prot.cStat)),
    numeroXml: txt(ide.nNF),
    serieXml: txt(ide.serie),
    dataEmissao: emissao.data,
    horaEmissao: emissao.hora,
    tipoEmissao: nomeTipoEmissao(txt(ide.tpEmis)),
    contingencia: !!txt(ide.tpEmis) && txt(ide.tpEmis) !== '1',
    tipoOperacao: txt(ide.tpNF) === '0' ? 'Entrada' : txt(ide.tpNF) === '1' ? 'Saída' : '',
    emitenteIe: txt(emit.IE),
    regimeTributario: REGIME[txt(emit.CRT)] ?? txt(emit.CRT),
    municipio: txt(enderEmit.xMun),
    uf: txt(enderEmit.UF),
    // Reforma Tributária (IBS/CBS); XML antigo: em branco.
    ibsUf: num(ibsCbs.gIBS?.gIBSUF?.vIBSUF),
    ibsMun: num(ibsCbs.gIBS?.gIBSMun?.vIBSMun),
    ibs: num(ibsCbs.gIBS?.vIBS),
    cbs: num(ibsCbs.gCBS?.vCBS),
    dataAutorizacaoData: autorizacao.data,
    horaAutorizacao: autorizacao.hora,
    tempoAutorizacaoSeg: emissao.instante != null && autorizacao.instante != null
      ? Math.round((autorizacao.instante - emissao.instante) / 1000)
      : null,
    tempoAutorizacao: emissao.instante != null && autorizacao.instante != null
      ? duracao(autorizacao.instante - emissao.instante)
      : '',
    numeroPedido: doInfCpl.numeroPedido,
    aplicativoEmissor: doInfCpl.aplicativoEmissor,
    // Programa emissor e versão (ide/verProc), ex.: "TOTVS Chef 4.3.2".
    versaoSistema: txt(ide.verProc),
    naturezaOperacao: txt(ide.natOp),
    ambiente: txt(ide.tpAmb) === '2' ? 'Homologação' : txt(ide.tpAmb) === '1' ? 'Produção' : '',
    clienteDocumento: txt(dest.CNPJ || dest.CPF || dest.idEstrangeiro),
    clienteNome: txt(dest.xNome),
    formasPagamento: distinct(pagamentos.map((p) => p.forma)).join(', '),
    troco: num(inf.pag?.vTroco),
    cfops: distinct(itens.map((d) => txt(d.prod?.CFOP))).join(', '),
    ncms: distinct(itens.map((d) => txt(d.prod?.NCM))).join(', '),
    qtdItens: itens.length,
    valorProdutos: num(tot.vProd),
    desconto: num(tot.vDesc),
    frete: num(tot.vFrete),
    outrasDespesas: num(tot.vOutro),
    valorNota: num(tot.vNF),
    baseIcms: num(tot.vBC),
    icms: num(tot.vICMS),
    pis: num(tot.vPIS),
    cofins: num(tot.vCOFINS),
    tributosAproximados: num(tot.vTotTrib),
    // Demais totais do XML (ICMSTot / ISSQNtot) e dados da operação.
    valorNotaXml: num(tot.vNF),
    // Valor pago = soma dos vPag (o troco tem coluna própria).
    totalPago: pagamentos.length ? Math.round(pagamentos.reduce((s, p) => s + p.valor, 0) * 100) / 100 : null,
    // Valor bruto = produtos + serviços (ISSQN), antes de desconto e acréscimo.
    valorBruto: (tot.vProd ?? inf.total?.ISSQNtot?.vServ) == null
      ? null
      : Math.round(((num(tot.vProd) ?? 0) + (num(inf.total?.ISSQNtot?.vServ) ?? 0)) * 100) / 100,
    // Acréscimo = outras despesas acessórias (vOutro, ex.: taxa de serviço).
    acrescimo: num(tot.vOutro),
    icmsDesonerado: num(tot.vICMSDeson),
    fcp: num(tot.vFCP),
    baseIcmsSt: num(tot.vBCST),
    icmsSt: num(tot.vST),
    fcpSt: num(tot.vFCPST),
    seguro: num(tot.vSeg),
    ii: num(tot.vII),
    ipi: num(tot.vIPI),
    ipiDevolvido: num(tot.vIPIDevol),
    valorServicosIss: num(inf.total?.ISSQNtot?.vServ),
    iss: num(inf.total?.ISSQNtot?.vISS),
    finalidade: FINALIDADE[txt(ide.finNFe)] ?? txt(ide.finNFe),
    presenca: PRESENCA[txt(ide.indPres)] ?? txt(ide.indPres),
    consumidorFinal: txt(ide.indFinal) === '1' ? 'Sim' : txt(ide.indFinal) === '0' ? 'Não' : '',
    modalidadeFrete: MOD_FRETE[txt(inf.transp?.modFrete)] ?? txt(inf.transp?.modFrete),
    clienteEmail: txt(dest.email),
    protocolo: txt(prot.nProt),
    dataAutorizacao: txt(prot.dhRecbto),
    codigoRetorno: txt(prot.cStat),
    motivoRetorno: txt(prot.xMotivo),
    informacoesAdicionais: infCpl.slice(0, 300)
  }
}
