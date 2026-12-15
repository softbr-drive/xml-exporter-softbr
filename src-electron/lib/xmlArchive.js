import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { store, lastExportStore, listProfileIds, withProfile, currentProfileId as activeId } from './store.js'
import { runQuery as runQueryDb } from './db.js'
import { DEFAULT_SQL } from './default-sql.js'
import { getConnectionWithPassword } from '../ipc/connections.js'

// Acervo diário de XMLs.
//
// Os caixas (cada conexão) muitas vezes estão desligados no dia do envio
// mensal. Para nenhuma nota se perder, uma vez por dia o app copia de cada
// conexão os XMLs do mês atual e do anterior para uma pasta local:
//
//   <acervo>\<CNPJ da empresa>\<AAAA-MM>\<chave>.xml
//   <acervo>\<CNPJ da empresa>\<AAAA-MM>\indice.json   (dados de cada nota)
//
// Roda sem janela, nas aberturas da tarefa agendada (e ao abrir o app); um
// caixa que já foi copiado no dia não é consultado de novo, um que falhou é
// tentado de novo na próxima abertura. Só grava nota nova ou alterada (ex.:
// cancelada depois). Meses com mais de RETENTION_MONTHS são apagados.
//
// Na consulta (ipc/query.js), uma conexão fora do ar é completada com as
// notas do acervo (ver readArchivedRows).

export const RETENTION_MONTHS = 60
const INDEX_NAME = 'indice.json'
const ARCHIVE_DIR_NAME = 'Acervo XML'

function isoDay (date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
}

function monthKey (date) {
  return isoDay(date).slice(0, 7)
}

function shiftDate (day, offset) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

function normalizeCnpj (value) {
  return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

// Por empresa (store.get('archive') é da empresa da vez).
export function isArchiveEnabled () {
  return store.get('archive')?.enabled !== false
}

// Alguma empresa com a cópia ligada (decide se a tarefa agendada existe).
export function isArchiveEnabledAnywhere () {
  return listProfileIds().some((id) => withProfile(id, isArchiveEnabled))
}

// A pasta é decidida uma vez e guardada: se a pasta de destino mudar depois,
// o acervo continua onde está (senão a consulta deixaria de achar as notas).
export function getArchiveFolder () {
  const settings = store.get('archive') ?? {}
  if (settings.folder) return settings.folder
  const base = store.get('destinationFolder') || path.join(app.getPath('documents'), 'TOTVS Food Xml')
  const folder = path.join(base, ARCHIVE_DIR_NAME)
  store.set('archive', { ...settings, folder })
  return folder
}

export function setArchiveFolder (folder) {
  store.set('archive', { ...store.get('archive'), folder })
}

export function setArchiveEnabled (enabled) {
  store.set('archive', { ...store.get('archive'), enabled: !!enabled })
}

function companyDir () {
  const cnpj = normalizeCnpj(store.get('company')?.cnpj)
  return cnpj ? path.join(getArchiveFolder(), cnpj) : null
}

function readIndex (dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, INDEX_NAME), 'utf-8'))
  } catch {
    return {}
  }
}

function writeIndex (dir, index) {
  const file = path.join(dir, INDEX_NAME)
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(index))
  fs.renameSync(tmp, file)
}

function safeName (value) {
  return String(value ?? '').replace(/[\\/:*?"<>|\s]/g, '_')
}

// Grava as linhas de UMA conexão, mês a mês, conforme chegam do banco (sem
// guardar tudo em memória). Devolve { novos, atualizados }.
function createWriter (baseDir, connection) {
  const months = new Map()
  const counts = { novos: 0, atualizados: 0 }

  function monthFor (date) {
    const key = monthKey(date)
    if (!months.has(key)) {
      const dir = path.join(baseDir, key)
      fs.mkdirSync(dir, { recursive: true })
      months.set(key, { dir, index: readIndex(dir), dirty: false })
    }
    return months.get(key)
  }

  function add (row) {
    const chave = safeName(row.chave)
    const emissao = row.dataEmissao instanceof Date ? row.dataEmissao : new Date(row.dataEmissao)
    if (!chave || !Number.isFinite(emissao.getTime())) return
    const xml = row.xmlContent == null ? null : String(row.xmlContent)
    const hash = xml ? createHash('sha1').update(xml).digest('hex') : null
    const month = monthFor(emissao)
    const previous = month.index[chave]
    if (previous && previous.h === hash && previous.status === row.status) return

    if (xml) fs.writeFileSync(path.join(month.dir, `${chave}.xml`), Buffer.from(xml, 'base64'))
    month.index[chave] = {
      h: hash,
      numero: row.numero,
      serie: row.serie,
      dataEmissao: emissao.toISOString(),
      valor: row.valor,
      tpEmissao: row.tpEmissao,
      status: row.status,
      conexao: connection.name,
      connId: connection.id
    }
    month.dirty = true
    if (previous) counts.atualizados++
    else counts.novos++
  }

  function close () {
    for (const month of months.values()) if (month.dirty) writeIndex(month.dir, month.index)
    return counts
  }

  return { add, close }
}

function applyRetention (baseDir, now) {
  const limit = new Date(now.getFullYear(), now.getMonth() - RETENTION_MONTHS, 1)
  const oldest = monthKey(limit)
  let entries = []
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isDirectory() && /^\d{4}-\d{2}$/.test(entry.name) && entry.name < oldest) {
      fs.rmSync(path.join(baseDir, entry.name), { recursive: true, force: true })
    }
  }
}

export function getArchiveStatus () {
  return {
    enabled: isArchiveEnabled(),
    folder: getArchiveFolder(),
    ...(lastExportStore.get('dailyArchive') ?? {})
  }
}

let running = null

// Cópia do dia de TODAS as empresas (uma por vez), ou só da empresa da tela
// (`onlyCurrent`, botão "Copiar agora"). `force` refaz mesmo as conexões já
// copiadas hoje. Nunca lança erro: o resultado vai pro estado de cada empresa.
// Devolve a situação da empresa da tela.
export function runDailyArchive ({ force = false, now = new Date(), onlyCurrent = false } = {}) {
  const current = currentProfileOrNull()
  const run = async () => {
    const ids = onlyCurrent ? [current] : listProfileIds()
    for (const id of ids) await withProfile(id, () => doRun(force, now))
  }
  if (!running) running = run().finally(() => { running = null })
  return running.then(() => getArchiveStatus())
}

function currentProfileOrNull () {
  return listProfileIds().find((id) => id === activeId()) ?? listProfileIds()[0]
}

async function doRun (force, now) {
  if (!isArchiveEnabled()) return getArchiveStatus()
  const baseDir = companyDir()
  const connections = store.get('connections') ?? []
  if (!baseDir || connections.length === 0) return getArchiveStatus()

  const today = isoDay(now)
  const saved = lastExportStore.get('dailyArchive') ?? {}
  const state = saved.day === today && !force
    ? { ...saved, done: { ...saved.done }, results: { ...saved.results } }
    : { day: today, done: {}, results: { ...(saved.results ?? {}) }, lastSuccess: { ...(saved.lastSuccess ?? {}) } }
  state.lastSuccess ??= {}

  const pending = connections.filter((c) => !state.done[c.id])
  if (pending.length === 0) return getArchiveStatus()

  // Mês anterior inteiro até hoje, com um dia de folga de cada lado (fuso do banco).
  const firstPrevious = isoDay(new Date(now.getFullYear(), now.getMonth() - 1, 1))
  const params = { dataInicial: shiftDate(firstPrevious, -1), dataFinal: shiftDate(today, 1) }
  const sqlText = store.get('customSql') || DEFAULT_SQL

  for (const conn of pending) {
    const writer = createWriter(baseDir, conn)
    try {
      const { connection, password } = getConnectionWithPassword(conn.id)
      await runQueryDb(connection, password, sqlText, params, (row) => {
        writer.add(row)
        return false
      })
      const counts = writer.close()
      const at = new Date().toISOString()
      state.done[conn.id] = at
      state.lastSuccess[conn.id] = at
      state.results[conn.id] = { name: conn.name, ok: true, at, ...counts }
    } catch (err) {
      try { writer.close() } catch { /* o que já foi gravado fica */ }
      state.results[conn.id] = {
        name: conn.name,
        ok: false,
        at: new Date().toISOString(),
        error: err?.message ?? String(err),
        lastSuccess: state.lastSuccess[conn.id] ?? null
      }
    }
  }
  // Conexão excluída não aparece mais no resumo.
  const ids = new Set(connections.map((c) => c.id))
  for (const id of Object.keys(state.results)) if (!ids.has(id)) delete state.results[id]

  state.lastRunAt = new Date().toISOString()
  lastExportStore.set('dailyArchive', state)
  try {
    applyRetention(baseDir, now)
  } catch (err) {
    console.warn('Acervo: não foi possível apagar meses antigos:', err.message)
  }
  return getArchiveStatus()
}

// Última cópia bem-sucedida de uma conexão (ISO), ou null.
export function lastArchiveOf (connectionId) {
  return (lastExportStore.get('dailyArchive') ?? {}).lastSuccess?.[connectionId] ?? null
}

// Notas do acervo de uma conexão para o período consultado, no mesmo formato
// das linhas do banco (xmlContent em base64). `selectRow` é o mesmo filtro de
// período da consulta. Lê só os meses do período, com um de folga.
export function readArchivedRows (connectionId, period, selectRow) {
  const baseDir = companyDir()
  if (!baseDir) return []
  const start = new Date(`${period.dataInicial}T00:00:00`)
  const end = new Date(`${period.dataFinal}T00:00:00`)
  const months = []
  for (let d = new Date(start.getFullYear(), start.getMonth() - 1, 1); d <= new Date(end.getFullYear(), end.getMonth() + 1, 1); d.setMonth(d.getMonth() + 1)) {
    months.push(monthKey(d))
  }
  const rows = []
  for (const key of months) {
    const dir = path.join(baseDir, key)
    const index = readIndex(dir)
    for (const [chave, entry] of Object.entries(index)) {
      if (entry.connId !== connectionId) continue
      let xmlContent = null
      if (entry.h) {
        try {
          xmlContent = fs.readFileSync(path.join(dir, `${chave}.xml`)).toString('base64')
        } catch {
          continue
        }
      }
      const row = {
        numero: entry.numero,
        serie: entry.serie,
        chave,
        dataEmissao: new Date(entry.dataEmissao),
        valor: entry.valor,
        tpEmissao: entry.tpEmissao,
        status: entry.status,
        xmlStatus: xmlContent ? 'DISPONÍVEL' : 'AUSENTE',
        xmlContent,
        arquivo: xmlContent ? path.join(dir, `${chave}.xml`) : ''
      }
      if (selectRow(row)) rows.push(row)
    }
  }
  return rows
}
