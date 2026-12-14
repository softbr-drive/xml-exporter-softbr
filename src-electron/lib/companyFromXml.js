import { store } from './store.js'
import { runQuery as runQueryDb } from './db.js'
import { DEFAULT_SQL } from './default-sql.js'
import { extractXmlFields } from './xmlFields.js'
import { getConnectionWithPassword } from '../ipc/connections.js'

// Empresa (CNPJ e razão social) lida do emitente dos XMLs dos caixas, em vez
// de digitada. Fantasia e email continuam editáveis na tela Empresa.

function isoDay (date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
}

// Conta os emitentes de uma lista de linhas (com `campos` já lidos) e devolve
// o mais frequente, com os demais (filiais/outros CNPJs) para aviso.
export function emitentePredominante (rows) {
  const counts = new Map()
  for (const row of rows ?? []) {
    const c = row?.campos ?? row
    if (!c?.emitenteCnpj) continue
    const atual = counts.get(c.emitenteCnpj) ?? { cnpj: c.emitenteCnpj, razaoSocial: c.emitenteRazao, fantasia: c.emitenteFantasia, notas: 0 }
    atual.notas++
    counts.set(c.emitenteCnpj, atual)
  }
  const lista = [...counts.values()].sort((a, b) => b.notas - a.notas)
  return lista.length ? { ...lista[0], outros: lista.slice(1) } : null
}

// Lê os XMLs mais recentes das conexões (15 dias; se não houver, 120 dias)
// até achar notas. Devolve { cnpj, razaoSocial, fantasia, notas, outros } ou
// { error } quando não deu para ler nenhum XML.
export async function detectCompanyFromXml () {
  const connections = store.get('connections') ?? []
  if (!connections.length) return { error: 'Cadastre a conexão de pelo menos um caixa.' }
  const sqlText = store.get('customSql') || DEFAULT_SQL
  const hoje = new Date()
  const erros = []
  for (const dias of [15, 120]) {
    const inicio = new Date(hoje)
    inicio.setDate(inicio.getDate() - dias)
    const params = { dataInicial: isoDay(inicio), dataFinal: isoDay(new Date(hoje.getTime() + 86_400_000)) }
    const amostra = []
    // Emitente predominante de cada conexão (cada empresa tem seus caixas:
    // conexão de outro CNPJ pode virar uma empresa nova).
    const porConexao = []
    for (const conn of connections) {
      const daConexao = []
      try {
        const { connection, password } = getConnectionWithPassword(conn.id)
        await runQueryDb(connection, password, sqlText, params, (row) => {
          // Só uma amostra: 200 notas por conexão bastam pra achar o emitente.
          if (daConexao.length < 200 && row.xmlContent) {
            const campos = extractXmlFields(row.xmlContent)
            if (campos?.emitenteCnpj) daConexao.push(campos)
          }
          return false
        })
      } catch (err) {
        erros.push(`${conn.name}: ${err?.message ?? err}`)
      }
      amostra.push(...daConexao)
      const dela = emitentePredominante(daConexao)
      if (dela) porConexao.push({ id: conn.id, name: conn.name, cnpj: dela.cnpj, razaoSocial: dela.razaoSocial, fantasia: dela.fantasia })
    }
    const achado = emitentePredominante(amostra)
    if (achado) {
      // Outros CNPJs, com as conexões em que eles predominam.
      const outros = achado.outros.map((o) => ({
        ...o,
        conexoes: porConexao.filter((c) => c.cnpj === o.cnpj).map((c) => ({ id: c.id, name: c.name }))
      }))
      return { ...achado, outros }
    }
  }
  return { error: erros.length ? `Não foi possível ler os XMLs (${erros.join('; ')}).` : 'Nenhuma nota com XML encontrada nos últimos 120 dias.' }
}

// Preenche a empresa a partir das notas de uma consulta, se ainda estiver
// vazia (instalações que pularam a tela Empresa). Não sobrescreve nada.
export function fillCompanyIfEmpty (rows) {
  const company = store.get('company') ?? {}
  if (String(company.cnpj ?? '').trim()) return
  const achado = emitentePredominante(rows)
  if (!achado) return
  store.set('company', {
    ...company,
    cnpj: achado.cnpj,
    razaoSocial: achado.razaoSocial ?? '',
    name: company.name || achado.fantasia || achado.razaoSocial || ''
  })
}
