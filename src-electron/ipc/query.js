import { getConnectionWithPassword } from './connections.js'
import { store } from '../lib/store.js'
import { DEFAULT_SQL, validateSql } from '../lib/default-sql.js'
import { runQuery as runQueryDb } from '../lib/db.js'
import { sendProblemsReport } from './export.js'
import { collectNfeFromFolders } from '../lib/nfeCopyFolders.js'
import { extractFromBase64, isInCollectionPeriod, withinCollectionPeriod } from '../lib/notaValidation.js'
import { lastArchiveOf, readArchivedRows } from '../lib/xmlArchive.js'
import { extractXmlFields } from '../lib/xmlFields.js'
import { fillCompanyIfEmpty } from '../lib/companyFromXml.js'

// Em algumas instalações a coluna de série (e às vezes número) vem como
// texto com zero à esquerda (ex.: "004"). Sem normalizar aqui, a mesma
// série acaba tratada como duas diferentes mais adiante — a validação e o
// log sempre trabalham com número puro (ex.: ao decodificar a chave de um
// arquivo recuperado de pasta), então "004" (string) e 4 (number) não
// batem como a mesma chave de agrupamento.
function toNumber (value) {
  return value !== undefined && value !== null && value !== '' ? Number(value) : value
}

function shiftDate (day, offset) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function getSql () {
  return store.get('customSql') || DEFAULT_SQL
}

export function getDefaultSql () {
  return DEFAULT_SQL
}

export function setSql (sqlText) {
  const result = validateSql(sqlText)
  if (!result.valid) throw new Error(result.message)
  store.set('customSql', sqlText)
  return getSql()
}

export function resetSql () {
  store.set('customSql', null)
  return DEFAULT_SQL
}

// Cada conexão representa um computador/caixa diferente, normalmente com
// séries próprias. O objetivo do app é unir essas fontes num lugar só —
// então consultar não escolhe UMA conexão, percorre TODAS e concatena o
// resultado. Uma conexão fora do ar não derruba as outras: o erro dela
// é reportado, mas o restante segue consolidado normalmente.
export async function run ({ dataInicial, dataFinal, automatic }) {
  if (!dataInicial || !dataFinal) throw new Error('Informe a data inicial e final.')

  const collectionDate = store.get('accountant')?.collectionDate ?? 'emission'
  const period = { dataInicial, dataFinal, collectionDate }
  // A data do banco pode estar em outro fuso e cair no dia vizinho. Na
  // autorização, a emissão também pode ter ocorrido muito antes do protocolo.
  const params = {
    dataInicial: collectionDate === 'authorization' ? '1753-01-01' : shiftDate(dataInicial, -1),
    dataFinal: collectionDate === 'authorization' ? dataFinal : shiftDate(dataFinal, 1)
  }
  const interior = collectionDate === 'emission'
    ? { dataInicial: shiftDate(dataInicial, 1), dataFinal: shiftDate(dataFinal, -1) }
    : null
  const sqlText = getSql()
  const validation = validateSql(sqlText)
  if (!validation.valid) throw new Error(validation.message)

  const connections = store.get('connections')
  if (connections.length === 0) {
    throw new Error('Nenhuma conexão configurada. Cadastre em Configurações → Conexões.')
  }

  const selectRow = (row) => {
    // No interior do período, um deslocamento de um dia não muda a inclusão.
    if (interior && withinCollectionPeriod(row.dataEmissao, interior)) return true
    return isInCollectionPeriod(extractFromBase64(row.xmlContent), period, row)
  }
  const normalize = (row, name) => ({ ...row, numero: toNumber(row.numero), serie: toNumber(row.serie), conexao: name })

  const results = await Promise.allSettled(
    connections.map(async (conn) => {
      const { connection, password } = getConnectionWithPassword(conn.id)
      const rows = await runQueryDb(connection, password, sqlText, params, selectRow)
      return rows.map((row) => normalize(row, connection.name))
    })
  )

  const rows = []
  const errors = []
  // Avisos que não impedem o envio (ex.: conexão fora do ar, mas o acervo
  // diário já tinha todas as notas do período).
  const notices = []
  let recoveredFromArchive = false
  results.forEach((result, i) => {
    const conn = connections[i]
    if (result.status === 'fulfilled') {
      rows.push(...result.value)
      return
    }
    const reason = result.reason?.message ?? String(result.reason)
    // Conexão fora do ar: completa com o acervo diário (lib/xmlArchive.js).
    let archived = []
    try {
      archived = readArchivedRows(conn.id, period, selectRow)
    } catch (err) {
      console.warn('Acervo: falha ao ler', conn.name, err.message)
    }
    if (archived.length === 0) {
      errors.push(`${conn.name}: ${reason}`)
      return
    }
    recoveredFromArchive = true
    const copiedAt = lastArchiveOf(conn.id)
    rows.push(...archived.map((row) => ({ ...normalize(row, conn.name), coletadoEm: copiedAt ?? null })))
    const copiedLabel = copiedAt ? new Date(copiedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '?'
    // Completo só se a última cópia foi feita depois do fim do período.
    const copied = copiedAt ? new Date(copiedAt) : null
    const copiedDay = copied
      ? [copied.getFullYear(), copied.getMonth() + 1, copied.getDate()].map((p) => String(p).padStart(2, '0')).join('-')
      : ''
    const complete = copiedDay > dataFinal
    const text = `${conn.name}: fora do ar; usadas ${archived.length} nota(s) do acervo diário (cópia de ${copiedLabel})`
    if (complete) notices.push(text + '.')
    else errors.push(`${text}, que pode não ter as notas mais recentes do período (${reason}).`)
  })

  if (!recoveredFromArchive && results.every((result) => result.status === 'rejected')) {
    if (!automatic) {
      const report = await sendProblemsReport({}, period, errors).catch((error) => ({ message: error.message }))
      if (report?.sent) errors.push('Relatório de problemas enviado à Software House.')
      else if (report?.message) errors.push(report.message)
    }
    throw new Error(`Não foi possível consultar nenhuma conexão:\n${errors.join('\n')}`)
  }

  // NF-e das pastas avulsas entram na tabela como mais uma "conexão", pra
  // todos os XMLs do período ficarem num lugar só (e na seleção do .zip).
  // Se a mesma chave já veio do banco, a do banco tem prioridade.
  const nfeFolders = store.get('nfeCopyFolders')
  const chavesBanco = new Set(rows.map((r) => r.chave).filter(Boolean))
  const nfeRows = await collectNfeFromFolders(nfeFolders, period, (folder) => {
    errors.push('Pasta de NF-e avulsa "' + folder + '": pasta não encontrada ou sem acesso')
  })
  rows.push(...nfeRows.filter((r) => !chavesBanco.has(r.chave)))

  // Data da coleta: quando a nota foi lida (banco = agora; acervo = a cópia).
  const agora = new Date().toISOString()
  for (const row of rows) if (row.coletadoEm === undefined) row.coletadoEm = agora

  // Campos extras lidos do XML (colunas opcionais da tabela). Em blocos,
  // devolvendo a vez ao processo entre eles pra janela não congelar.
  for (let i = 0; i < rows.length; i++) {
    rows[i].campos = extractXmlFields(rows[i].xmlContent)
    if (i % 500 === 499) await new Promise((resolve) => setImmediate(resolve))
  }

  fillCompanyIfEmpty(rows)

  const count = rows.length
  const totalValor = rows.reduce((sum, row) => sum + (Number(row.valor) || 0), 0)

  return { rows, count, totalValor, errors, notices, collectionDate }
}
