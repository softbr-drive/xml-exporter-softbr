// Monta os números do Dashboard Gerencial a partir das linhas da consulta
// (tabela de notas). Cada linha traz `campos`, lido do XML
// (src-electron/lib/xmlFields.js). Separado pelas abas da tela:
// Faturamento, Financeiro, Fiscal e Estatísticas.
import { situacaoFiscal, emContingencia, valorTotal } from './notaColumns.js'

// Data/hora como o PDV gravou (mesma regra da coluna "Data de Emissão").
function partesEmissao (row) {
  const c = row.campos
  if (c?.dataEmissao) {
    const [d, m, a] = c.dataEmissao.split('/')
    return { dia: `${a}-${m}-${d}`, hora: c.horaEmissao ? Number(c.horaEmissao.slice(0, 2)) : null }
  }
  const value = row.dataEmissao
  const text = value instanceof Date ? value.toISOString() : String(value ?? '')
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/)
  return m ? { dia: `${m[1]}-${m[2]}-${m[3]}`, hora: m[4] !== undefined ? Number(m[4]) : null } : null
}

function somar (mapa, chave, valor, qtd = 1) {
  const atual = mapa.get(chave) ?? { label: chave, value: 0, count: 0 }
  atual.value += valor
  atual.count += qtd
  mapa.set(chave, atual)
}

const ordenar = (mapa) => [...mapa.values()].sort((a, b) => b.value - a.value)

// Lista longa: os N maiores e o resto somado em "Outros".
export function topN (items, n) {
  if (items.length <= n) return items
  const resto = items.slice(n)
  return [...items.slice(0, n), {
    label: `Outros (${resto.length})`,
    value: resto.reduce((s, i) => s + i.value, 0),
    count: resto.reduce((s, i) => s + i.count, 0)
  }]
}

export const NOMES_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const ELETRONICOS = /cart|pix|transfer|dep[oó]sito|boleto|vale|digital/i
const FAIXAS_TICKET = [
  [0, 20, 'Até R$ 20'], [20, 50, 'R$ 20 a 50'], [50, 100, 'R$ 50 a 100'],
  [100, 200, 'R$ 100 a 200'], [200, 500, 'R$ 200 a 500'], [500, Infinity, 'Acima de R$ 500']
]
const IMPOSTOS = [
  ['icms', 'ICMS'], ['icmsSt', 'ICMS ST'], ['fcp', 'FCP'], ['pis', 'PIS'], ['cofins', 'COFINS'],
  ['ipi', 'IPI'], ['iss', 'ISS'], ['ibs', 'IBS'], ['cbs', 'CBS']
]

export function buildDashboard (rows) {
  const k = {
    faturamento: 0, bruto: 0, mercadoria: 0, servico: 0, vendas: 0, itens: 0,
    descontos: 0, acrescimos: 0, frete: 0, troco: 0, pago: 0, eletronico: 0,
    tributos: 0, semXml: 0, maiorVenda: 0, identificados: 0,
    documentos: 0, autorizadas: 0, canceladas: 0, valorCanceladas: 0, inutilizadas: 0,
    denegadas: 0, rejeitadas: 0, pendentes: 0, contingencia: 0, nfe: 0, nfce: 0,
    tempoAutSoma: 0, tempoAutQtd: 0
  }
  const impostos = Object.fromEntries(IMPOSTOS.map(([key]) => [key, 0]))
  const pagamento = new Map()
  const pagamentoDia = new Map() // dia -> Map(forma -> valor)
  const caixa = new Map()
  const serie = new Map()
  const cfop = new Map()
  const ncm = new Map()
  const produto = new Map()
  const dia = new Map()
  const hora = new Map()
  const tipoEmissao = new Map()
  const calor = Array.from({ length: 7 }, () => Array(24).fill(0)) // semana x hora (qtd)
  const faixas = FAIXAS_TICKET.map(([, , label]) => ({ label, value: 0, count: 0 }))
  const tickets = []

  for (const row of rows ?? []) {
    const s = situacaoFiscal(row)
    if (s === 'Inutilizada') { k.inutilizadas++; continue }
    k.documentos++
    if (emContingencia(row)) k.contingencia++
    const c = row.campos
    if (c?.modeloCodigo === '55') k.nfe++
    else k.nfce++
    if (s === 'Cancelada') { k.canceladas++; k.valorCanceladas += Number(valorTotal(row)) || 0; continue }
    if (s === 'Denegada') { k.denegadas++; continue }
    if (s === 'Rejeitada') { k.rejeitadas++; continue }
    if (s === 'Pendente') { k.pendentes++; continue }
    k.autorizadas++
    if (!c) { k.semXml++; continue }

    const valor = c.valorNota ?? (Number(row.valor) || 0)
    k.faturamento += valor
    k.bruto += c.valorBruto ?? valor
    k.servico += c.servico ?? 0
    k.mercadoria += c.mercadoria ?? valor
    k.vendas++
    k.descontos += c.desconto ?? 0
    k.acrescimos += c.acrescimo ?? 0
    k.frete += c.frete ?? 0
    k.troco += c.troco ?? 0
    k.pago += c.totalPago ?? 0
    k.tributos += c.tributosAproximados ?? 0
    k.maiorVenda = Math.max(k.maiorVenda, valor)
    if (c.clienteDocumento) k.identificados++
    if (c.tempoAutorizacaoSeg != null && c.tempoAutorizacaoSeg >= 0 && !c.contingencia) {
      k.tempoAutSoma += c.tempoAutorizacaoSeg
      k.tempoAutQtd++
    }
    for (const [key] of IMPOSTOS) impostos[key] += c[key] ?? 0
    tickets.push(valor)
    const faixa = FAIXAS_TICKET.findIndex(([min, max]) => valor >= min && valor < max)
    if (faixa >= 0) { faixas[faixa].value += valor; faixas[faixa].count++ }

    const quando = partesEmissao(row)
    for (const [forma, v] of c.pag ?? []) {
      const nome = forma || 'Não informado'
      somar(pagamento, nome, v)
      if (ELETRONICOS.test(nome)) k.eletronico += v
      if (quando) {
        const porForma = pagamentoDia.get(quando.dia) ?? new Map()
        porForma.set(nome, (porForma.get(nome) ?? 0) + v)
        pagamentoDia.set(quando.dia, porForma)
      }
    }
    somar(caixa, row.conexao || '—', valor)
    somar(serie, `Série ${row.serie ?? '—'}`, valor)
    somar(tipoEmissao, c.tipoEmissao || 'Normal', valor)
    for (const [key, [v, q]] of Object.entries(c.cfop ?? {})) somar(cfop, key, v, q)
    for (const [key, [v, q]] of Object.entries(c.ncm ?? {})) somar(ncm, key, v, q)
    for (const [key, [v, q]] of Object.entries(c.prod ?? {})) {
      somar(produto, key || 'Sem descrição', v, q)
      k.itens += q
    }
    if (quando) {
      somar(dia, quando.dia, valor)
      if (quando.hora !== null) {
        somar(hora, quando.hora, valor)
        calor[new Date(`${quando.dia}T12:00:00Z`).getUTCDay()][quando.hora]++
      }
    }
  }

  k.ticketMedio = k.vendas ? k.faturamento / k.vendas : 0
  k.itensPorVenda = k.vendas ? k.itens / k.vendas : 0
  k.tempoAutMedio = k.tempoAutQtd ? k.tempoAutSoma / k.tempoAutQtd : null
  tickets.sort((a, b) => a - b)
  k.ticketMediano = tickets.length ? tickets[Math.floor(tickets.length / 2)] : 0

  // Dias em ordem, preenchendo dias sem venda com zero.
  const dias = [...dia.keys()].sort()
  const porDia = []
  if (dias.length) {
    for (let d = new Date(`${dias[0]}T12:00:00Z`); d <= new Date(`${dias.at(-1)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10)
      const item = dia.get(key)
      porDia.push({ key, label: key.slice(8, 10), title: key.split('-').reverse().join('/'), value: item?.value ?? 0, count: item?.count ?? 0 })
    }
  }
  const comVenda = porDia.filter((d) => d.count > 0)
  k.diasComVenda = comVenda.length
  k.mediaDiaria = comVenda.length ? k.faturamento / comVenda.length : 0
  k.melhorDia = comVenda.reduce((best, d) => (d.value > (best?.value ?? -1) ? d : best), null)

  const semana = NOMES_SEMANA.map((label) => ({ label, value: 0, count: 0 }))
  for (const [key, item] of dia) {
    const s = semana[new Date(`${key}T12:00:00Z`).getUTCDay()]
    s.value += item.value
    s.count += item.count
  }

  // Da primeira à última hora com venda (horas vazias no meio aparecem zeradas).
  const horas = [...hora.keys()]
  const porHora = []
  if (horas.length) {
    for (let h = Math.min(...horas); h <= Math.max(...horas); h++) {
      porHora.push({ label: `${h}h`, title: `${h}h às ${h}h59`, value: hora.get(h)?.value ?? 0, count: hora.get(h)?.count ?? 0 })
    }
  }
  const horasUsadas = porHora.filter((h) => h.count > 0)
  k.horaPico = horasUsadas.reduce((best, h) => (h.value > (best?.value ?? -1) ? h : best), null)

  // Formas de pagamento por dia: as 4 maiores e o resto em "Outras".
  const formas = ordenar(pagamento)
  const principais = formas.slice(0, 4).map((f) => f.label)
  const pagamentoPorDia = {
    formas: formas.length > 4 ? [...principais, 'Outras'] : principais,
    dias: porDia.map((d) => {
      const m = pagamentoDia.get(d.key) ?? new Map()
      const linha = principais.map((f) => m.get(f) ?? 0)
      if (formas.length > 4) linha.push([...m].filter(([f]) => !principais.includes(f)).reduce((s, [, v]) => s + v, 0))
      return linha
    })
  }

  return {
    kpi: k,
    impostos: IMPOSTOS.map(([key, label]) => ({ label, value: impostos[key], count: 0 })).filter((i) => i.value > 0),
    pagamento: formas,
    pagamentoPorDia,
    caixa: ordenar(caixa),
    serie: ordenar(serie),
    tipoEmissao: ordenar(tipoEmissao),
    cfop: ordenar(cfop),
    ncm: ordenar(ncm),
    produto: ordenar(produto),
    produtoQtd: [...produto.values()].sort((a, b) => b.count - a.count),
    porDia,
    porHora,
    semana,
    calor,
    faixas
  }
}
