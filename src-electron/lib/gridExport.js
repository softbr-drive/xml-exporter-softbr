import { createRequire } from 'node:module'

// Exportação da grade da tela inicial (Excel, CSV e PDF) exatamente como o
// usuário está vendo: linhas filtradas e ordenadas, só as colunas visíveis.
// O renderer manda tudo pronto: colunas {label, type, width} e linhas com
// texto (ou número, nas colunas de valor/quantidade).

const require = createRequire(import.meta.url)
let ExcelJS = null
function getExcelJS () {
  if (!ExcelJS) ExcelJS = require('exceljs')
  return ExcelJS
}

const MOEDA_FMT = '"R$" #,##0.00'
const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function textoCelula (col, valor) {
  if (valor === null || valor === undefined || valor === '') return ''
  if (col.type === 'money') return moeda.format(valor)
  if (col.type === 'number') return String(valor).replace('.', ',')
  return String(valor)
}

export async function buildGridXlsx ({ titulo, empresa, colunas, linhas, totais }) {
  const wb = new (getExcelJS().Workbook)()
  const ws = wb.addWorksheet('Notas', { views: [{ state: 'frozen', ySplit: 1 }] })
  ws.columns = colunas.map((c) => ({ header: c.label, width: Math.max(8, Math.round((c.width ?? 120) / 7)) }))
  const head = ws.getRow(1)
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } }
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1976D2' } }
  head.alignment = { vertical: 'middle' }
  for (const linha of linhas) {
    // Texto continua texto (chave, CNPJ, códigos com zero à esquerda).
    const row = ws.addRow(linha.map((v) => (v === null || v === undefined ? '' : v)))
    colunas.forEach((c, i) => {
      const cell = row.getCell(i + 1)
      if (c.type === 'money' && typeof linha[i] === 'number') cell.numFmt = MOEDA_FMT
      if (c.type === 'text') cell.numFmt = '@'
    })
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, colunas.length) } }
  if (totais?.length) {
    ws.addRow([])
    for (const t of totais) ws.addRow([t]).font = { italic: true }
  }
  ws.addRow([])
  ws.addRow([[titulo, empresa].filter(Boolean).join(' - ')]).font = { color: { argb: 'FF757575' } }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

// CSV no padrão brasileiro: separador ";", vírgula decimal, BOM UTF-8.
// Chave e códigos vão entre aspas como texto; o Excel não corta zeros.
function csvCampo (valor) {
  const s = String(valor ?? '')
  return /[";\r\n]/.test(s) || /^\d{12,}$/.test(s) || /^0\d/.test(s)
    ? `"${s.replace(/"/g, '""')}"`
    : s
}
export function buildGridCsv ({ colunas, linhas }) {
  const out = [colunas.map((c) => csvCampo(c.label)).join(';')]
  for (const linha of linhas) {
    out.push(linha.map((v, i) => {
      const c = colunas[i]
      if ((c.type === 'money' || c.type === 'number') && typeof v === 'number') {
        return c.type === 'money' ? v.toFixed(2).replace('.', ',') : String(v).replace('.', ',')
      }
      // Número grande (chave de acesso) como fórmula de texto: o Excel abre sem notação científica.
      const s = String(v ?? '')
      if (/^\d{15,}$/.test(s)) return `="${s}"`
      return csvCampo(s)
    }).join(';'))
  }
  return '﻿' + out.join('\r\n') + '\r\n'
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch])

export function buildGridHtml ({ titulo, empresa, colunas, linhas, totais }) {
  const total = colunas.reduce((s, c) => s + (c.width ?? 120), 0) || 1
  const ths = colunas.map((c) => `<th${c.type === 'money' || c.type === 'number' ? ' class="r"' : ''} style="width:${((c.width ?? 120) / total * 100).toFixed(2)}%">${esc(c.label)}</th>`).join('')
  const trs = linhas.map((linha) => '<tr>' + linha.map((v, i) => {
    const c = colunas[i]
    const right = c.type === 'money' || c.type === 'number'
    return `<td${right ? ' class="r"' : ''}>${esc(textoCelula(c, v))}</td>`
  }).join('') + '</tr>').join('')
  const emitido = new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    @page { size: A4 landscape; margin: 10mm; }
    body { font-family: Arial, Helvetica, sans-serif; font-size: 7.5pt; color: #222; }
    h1 { font-size: 12pt; margin: 0 0 2px; }
    .sub { color: #666; margin-bottom: 8px; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    th { background: #1976d2; color: #fff; text-align: left; padding: 3px; font-weight: bold; }
    td { padding: 2px 3px; border-bottom: 1px solid #e0e0e0; overflow-wrap: anywhere; }
    tr:nth-child(even) td { background: #f6f8fb; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    .r { text-align: right; white-space: nowrap; }
    .totais { margin-top: 8px; color: #333; }
    .totais div { margin: 2px 0; }
  </style></head><body>
    <h1>${esc(titulo)}</h1>
    <div class="sub">${esc(empresa)}${empresa ? ' · ' : ''}${linhas.length} linha(s) · emitido em ${esc(emitido)}</div>
    <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
    <div class="totais">${(totais ?? []).map((t) => `<div>${esc(t)}</div>`).join('')}</div>
  </body></html>`
}
