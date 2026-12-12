// Monta os números do dashboard a partir das linhas da consulta (tabela de
// notas). Cada linha traz `campos` lido do XML (src-electron/lib/xmlFields.js).

// Notas que não são venda: canceladas, inutilizadas, denegadas, rejeitadas.
const NAO_VENDA = /cancel|inutiliz|deneg|rejeit/i

// Data/hora como o PDV gravou (mesma regra da coluna "Data emissão").
function partesEmissao (value) {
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

export function buildDashboard (rows) {
  const kpi = { faturamento: 0, mercadoria: 0, servico: 0, vendas: 0, itens: 0, descontos: 0, tributos: 0, canceladas: 0, valorCanceladas: 0, semXml: 0 }
  const pagamento = new Map()
  const caixa = new Map()
  const cfop = new Map()
  const ncm = new Map()
  const produto = new Map()
  const dia = new Map()
  const hora = new Map()

  for (const row of rows ?? []) {
    if (NAO_VENDA.test(String(row.status ?? ''))) {
      kpi.canceladas++
      kpi.valorCanceladas += Number(row.valor) || 0
      continue
    }
    const c = row.campos
    if (!c) {
      kpi.semXml++
      continue
    }
    const valor = c.valorNota ?? (Number(row.valor) || 0)
    kpi.faturamento += valor
    kpi.servico += c.servico ?? 0
    kpi.mercadoria += c.mercadoria ?? valor
    kpi.vendas++
    kpi.descontos += c.desconto ?? 0
    kpi.tributos += c.tributosAproximados ?? 0

    for (const [forma, v] of c.pag ?? []) somar(pagamento, forma || 'Não informado', v)
    somar(caixa, row.conexao || '—', valor)
    for (const [k, [v, q]] of Object.entries(c.cfop ?? {})) somar(cfop, k, v, q)
    for (const [k, [v, q]] of Object.entries(c.ncm ?? {})) somar(ncm, k, v, q)
    for (const [k, [v, q]] of Object.entries(c.prod ?? {})) {
      somar(produto, k || 'Sem descrição', v, q)
      kpi.itens += q
    }
    const quando = partesEmissao(row.dataEmissao)
    if (quando) {
      somar(dia, quando.dia, valor)
      if (quando.hora !== null) somar(hora, quando.hora, valor)
    }
  }

  kpi.ticketMedio = kpi.vendas ? kpi.faturamento / kpi.vendas : 0

  // Dias em ordem, preenchendo dias sem venda com zero.
  const dias = [...dia.keys()].sort()
  const porDia = []
  if (dias.length) {
    for (let d = new Date(`${dias[0]}T12:00:00Z`); d <= new Date(`${dias.at(-1)}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      const key = d.toISOString().slice(0, 10)
      const item = dia.get(key)
      porDia.push({ label: key.slice(8, 10), title: key.split('-').reverse().join('/'), value: item?.value ?? 0, count: item?.count ?? 0 })
    }
  }
  // Dia da semana (domingo a sábado), pela data de emissão.
  const NOMES_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
  const semana = NOMES_SEMANA.map((label) => ({ label, value: 0, count: 0 }))
  for (const [key, item] of dia) {
    const s = semana[new Date(`${key}T12:00:00Z`).getUTCDay()]
    s.value += item.value
    s.count += item.count
  }

  const horas = [...hora.keys()]
  const porHora = []
  if (horas.length) {
    for (let h = Math.min(...horas); h <= Math.max(...horas); h++) {
      const item = hora.get(h)
      porHora.push({ label: `${h}h`, title: `${h}h às ${h}h59`, value: item?.value ?? 0, count: item?.count ?? 0 })
    }
  }

  return {
    kpi,
    pagamento: ordenar(pagamento),
    caixa: ordenar(caixa),
    cfop: ordenar(cfop),
    ncm: ordenar(ncm),
    produto: ordenar(produto),
    porDia,
    porHora,
    semana
  }
}
