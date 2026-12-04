import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import ExcelJS from 'exceljs'
import { dedupeByChave, faturamentoDoLote, runValidation } from '../src-electron/lib/notaValidation.js'
import { buildLogWorkbookBuffer } from '../src-electron/lib/xlsxReport.js'

const cnpj = '12345678000100'
const periodo = { dataInicial: '2026-11-01', dataFinal: '2026-11-30', collectionDate: 'emission' }
const item = xml => ({ xmlContent: Buffer.from(xml).toString('base64') })

function nota ({ numero = 1, serie = 1, emitente = cnpj, modelo = '65', tpEmis = '1', valor = '12.34', codigo, variante = '1', status } = {}) {
  const chave = '502611' + emitente + modelo + String(serie).padStart(3, '0') +
    String(numero).padStart(9, '0') + tpEmis + '00000000' + variante
  const protocolo = codigo
    ? `<protNFe><infProt><chNFe>${chave}</chNFe><cStat>${codigo}</cStat><nProt>123</nProt></infProt></protNFe>` : ''
  const xml = `<nfeProc><NFe><infNFe Id="NFe${chave}"><ide><mod>${modelo}</mod><serie>${serie}</serie><nNF>${numero}</nNF><tpEmis>${tpEmis}</tpEmis><dhEmi>2026-11-01T00:00:53-03:00</dhEmi></ide><emit><CNPJ>${emitente}</CNPJ></emit><total><ICMSTot><vNF>${valor}</vNF></ICMSTot></total></infNFe></NFe>${protocolo}</nfeProc>`
  return { ...item(xml), chave, numero, serie, status, valor: 999 }
}

function cancelamento (chave, codigo = '135') {
  return item(`<procEventoNFe><retEvento><infEvento><chNFe>${chave}</chNFe><cStat>${codigo}</cStat><tpEvento>110111</tpEvento></infEvento></retEvento></procEventoNFe>`)
}

function inutilizacao (ini, fim, cStat = '102') {
  return item(`<procInutNFe><inutNFe><infInut><nNFIni>${ini}</nNFIni></infInut></inutNFe><retInutNFe><infInut><cUF>50</cUF><ano>26</ano><CNPJ>${cnpj}</CNPJ><mod>65</mod><serie>1</serie><nNFIni>${ini}</nNFIni><nNFFin>${fim}</nNFFin><nProt>123</nProt><cStat>${cStat}</cStat><dhRecbto>2026-11-02T12:00:00-04:00</dhRecbto></infInut></retInutNFe></procInutNFe>`)
}

for (const [name, options, status, cents] of [
  ['autorizada', { codigo: '100' }, 'AUTORIZADA', 1234],
  ['contingência sem protocolo com status legado pendente', { tpEmis: '9', status: 'Pendente' }, 'CONTINGÊNCIA', 1234],
  ['contingência NF-e', { modelo: '55', tpEmis: '6' }, 'CONTINGÊNCIA', 1234],
  ['tipo incompatível não caracteriza contingência, mas a nota está emitida', { modelo: '55', tpEmis: '9' }, 'EMITIDA SEM AUTORIZAÇÃO CONFIRMADA', 1234],
  ['rejeitada mesmo em contingência', { codigo: '225', tpEmis: '9' }, 'REJEITADA', 0],
  ['denegada', { codigo: '110' }, 'DENEGADA', 0],
  ['normal sem protocolo ou status de origem', {}, 'EMITIDA SEM AUTORIZAÇÃO CONFIRMADA', 1234],
  ['normal com autorização registrada na origem', { status: 'AUTORIZADA' }, 'AUTORIZADA', 1234],
  ['normal com contingência registrada na origem', { status: 'CONTINGENCIA' }, 'CONTINGÊNCIA', 1234]
]) {
  test(name, () => {
    const [row] = dedupeByChave([nota(options)]).kept
    assert.equal(row.status, status)
    assert.equal(row.valor, 12.34)
    assert.equal(row.fiscal.valorFaturamentoCentavos, cents)
  })
}

test('XML original, processado, duplicatas e contingência posteriormente autorizada', () => {
  const original = nota({ tpEmis: '9' })
  const processado = nota({ tpEmis: '9', codigo: '150' })
  const { kept, duplicates } = dedupeByChave([original, original, processado])
  assert.equal(duplicates.length, 2)
  assert.equal(kept[0].status, 'AUTORIZADA')
  assert.equal(kept[0].fiscal.contingencia, true)
  assert.equal(faturamentoDoLote([...kept, ...kept]), 12.34)
})

test('protocolo de outra chave não autoriza a nota', () => {
  const original = nota({ codigo: '100' })
  const xml = Buffer.from(original.xmlContent, 'base64').toString()
    .replace('<chNFe>' + original.chave, '<chNFe>' + nota({ numero: 2 }).chave)
  const [row] = dedupeByChave([item(xml)]).kept
  assert.equal(row.status, 'EMITIDA SEM AUTORIZAÇÃO CONFIRMADA')
  assert.equal(row.fiscal.protocoloAutorizacao, false)
  assert.equal(row.fiscal.valorFaturamentoCentavos, 1234)
  assert.ok(row.inconsistencias.some(message => message.includes('Chave do protocolo')))
})

test('chaves diferentes são sinalizadas; vendas de empresas, modelos, séries ou números diferentes permanecem', () => {
  const rows = [
    nota({ tpEmis: '9' }), nota({ codigo: '100', variante: '2' }), nota({ numero: 2, codigo: '100' }),
    nota({ serie: 2, codigo: '100' }), nota({ emitente: '98765432000199', codigo: '100' }),
    nota({ modelo: '55', codigo: '100' })
  ]
  const { kept } = dedupeByChave(rows)
  assert.equal(kept.length, 5)
  assert.equal(kept.filter(row => row.inconsistencias.length).length, 1)
  assert.equal(faturamentoDoLote(rows), 61.70)
})

for (const options of [{ codigo: '100' }, { tpEmis: '9' }]) {
  test(`cancelamento posterior de ${options.codigo ? 'autorizada' : 'contingência'}`, () => {
    const original = nota(options)
    assert.equal(faturamentoDoLote([original, cancelamento(original.chave, '136')]), 12.34)
    const { kept } = dedupeByChave([original, cancelamento(original.chave)])
    assert.equal(kept.length, 1)
    assert.equal(kept[0].status, 'CANCELADA')
    assert.equal(kept[0].valor, 12.34)
    assert.equal(faturamentoDoLote(kept), 0)
  })
}

test('reprocessamento por pasta com evento separado e faixa inutilizada', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xml-faturamento-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const original = nota({ codigo: '100' })
  const rows = [original, cancelamento(original.chave), inutilizacao(2, 4), nota({ numero: 5, tpEmis: '9' })]
  await Promise.all(rows.map((row, i) => fs.writeFile(path.join(dir, 'documento-' + i + '.xml'), Buffer.from(row.xmlContent, 'base64'))))
  const result = await runValidation({ rows: [], folders: [dir], period: periodo, companyCnpj: cnpj })
  assert.equal(result.totalValor, 12.34)
  assert.deepEqual(result.finalItems.map(row => row.status).sort(), ['CANCELADA', 'CONTINGÊNCIA', 'INUTILIZADA'])
  const rerun = await runValidation({ rows: result.finalItems, folders: [dir], period: periodo, companyCnpj: cnpj })
  assert.equal(rerun.totalValor, result.totalValor)
  assert.equal(rerun.finalItems.length, result.finalItems.length)
})

test('Resumo e XMLs conciliam em centavos, com faixas de inutilização sobrepostas', async () => {
  const rows = [
    nota({ codigo: '100', valor: '0.10' }),
    nota({ numero: 2, tpEmis: '9', valor: '0.20' }),
    inutilizacao(3, 5), inutilizacao(4, 6),
    nota({ numero: 7, codigo: '100', tpEmis: '9', valor: '0.01' }),
    nota({ numero: 8, codigo: '225' })
  ]
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(await buildLogWorkbookBuffer(rows, 'emission'))
  const resumo = workbook.getWorksheet('Resumo')
  const metrics = new Map(resumo.getRows(1, resumo.rowCount).map(row => [row.getCell(1).value, row.getCell(2).value]))
  const xmls = workbook.getWorksheet('XMLs')
  const values = xmls.getRows(2, rows.length).map(row => Math.round(row.getCell(32).value * 100))
  assert.equal(values.reduce((a, b) => a + b, 0), Math.round(metrics.get('Faturamento operacional') * 100))
  assert.equal(metrics.get('Faturamento operacional'), 0.31)
  assert.equal(metrics.get('Quantidade de numerações inutilizadas'), 4)
  assert.equal(metrics.get('Quantidade de quebras de sequência não justificadas'), 0)
  assert.equal(metrics.get('Quantidade de documentos considerados no faturamento'), 3)
})

test('reprocessamento recupera o status anterior pela chave sem simular protocolo', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'xml-status-anterior-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  await fs.mkdir(path.join(dir, 'xml'))
  await fs.mkdir(path.join(dir, 'log'))
  const rows = [nota({ numero: 1 }), nota({ numero: 2 }), nota({ numero: 3 }), nota({ numero: 4 })]
  for (const row of rows) {
    await fs.writeFile(path.join(dir, 'xml', row.chave + '.xml'), Buffer.from(row.xmlContent, 'base64'))
  }
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('XMLs')
  sheet.addRows([
    ['Chave de Acesso', 'Status', 'Status original'],
    [rows[0].chave, 'CONTINGENCIA'],
    [rows[1].chave, 'AUTORIZADA'],
    [rows[3].chave, 'CANCELADA', 'AUTORIZADA']
  ])
  await workbook.xlsx.writeFile(path.join(dir, 'log', 'Relatorio_XML.xlsx'))
  const result = await runValidation({ rows: [], folders: [dir], period: periodo, companyCnpj: cnpj })
  const ordered = result.finalItems.sort((a, b) => a.numero - b.numero)
  assert.deepEqual(ordered.map(row => row.status), ['CONTINGÊNCIA', 'AUTORIZADA', 'EMITIDA SEM AUTORIZAÇÃO CONFIRMADA', 'CANCELADA'])
  assert.ok(ordered.every(row => !row.fiscal.protocoloAutorizacao))
  assert.equal(result.totalValor, 37.02)
  const report = new ExcelJS.Workbook()
  await report.xlsx.load(await buildLogWorkbookBuffer(result.finalItems, 'emission'))
  const summary = report.getWorksheet('Resumo')
  const metrics = new Map(summary.getRows(1, summary.rowCount).map(row => [row.getCell(1).value, row.getCell(2).value]))
  assert.equal(metrics.get('Valor de documentos emitidos sem autorização confirmada fora das contingências'), 12.34)
  assert.equal(metrics.get('Faturamento operacional'), 37.02)
})
