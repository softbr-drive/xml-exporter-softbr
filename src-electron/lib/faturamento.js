const contingencyTypes = { 55: ['2', '3', '4', '5', '6', '7'], 65: ['4', '9'] }
const emitidaSemAutorizacao = 'EMITIDA SEM AUTORIZAÇÃO CONFIRMADA'

export function isContingencia (modelo, tpEmis) {
  return contingencyTypes[modelo]?.includes(String(tpEmis)) ?? false
}

export function centavos (value) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? '').trim())
  if (!match) return null
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'))
  return Number.isSafeInteger(cents) ? cents : null
}

export function classificarFiscal (parsed, item = {}) {
  const statusOrigem = String(item.statusOriginal ?? item.status ?? '').trim()
  const statusNormalizado = statusOrigem.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase()
  const cStat = String(parsed.cStat ?? '')
  const contingencia = !!parsed.contingencia
  const protocoloAutorizacao = !!parsed.temProtocolo && ['100', '150'].includes(cStat)
  const inutilizacaoConfirmada = parsed.tipo === 'inutilizacao' && cStat === '102' && !!parsed.temProtocolo
  const inconsistencias = new Set(item.inconsistencias ?? [])
  let status = 'NÃO IDENTIFICADA'

  if (parsed.tipo === 'inutilizacao') {
    if (inutilizacaoConfirmada) status = 'INUTILIZADA'
    else inconsistencias.add('Inutilização sem confirmação da SEFAZ')
  } else if (parsed.tipo === 'nfe' && ['55', '65'].includes(parsed.modelo)) {
    if (item.cancelamentoConfirmado || parsed.cancelamentoVinculado || /cancelad/i.test(statusOrigem) || ['101', '151', '155'].includes(cStat)) status = 'CANCELADA'
    else if (['110', '301', '302', '303'].includes(cStat) || /denegad/i.test(parsed.xMotivo ?? '')) status = 'DENEGADA'
    else if (protocoloAutorizacao) status = 'AUTORIZADA'
    else if (/rejei/i.test(parsed.xMotivo ?? '') || (/^[2-9]\d\d$/.test(cStat) && cStat !== '999')) status = 'REJEITADA'
    else if (/denegad/i.test(statusOrigem)) status = 'DENEGADA'
    else if (/rejeitad/i.test(statusOrigem)) status = 'REJEITADA'
    else if (/inutilizad/i.test(statusOrigem)) status = 'INUTILIZADA'
    else if (contingencia || ['CONTINGENCIA', 'OFFLINE'].includes(statusNormalizado)) status = 'CONTINGÊNCIA'
    else if (statusNormalizado === 'AUTORIZADA') status = 'AUTORIZADA'
    else if (/^\d{44}$/.test(parsed.chave ?? '') && parsed.cnpj &&
        Number.isInteger(parsed.numero) && parsed.numero > 0 && Number.isInteger(parsed.serie) &&
        parsed.dataEmissao) status = emitidaSemAutorizacao
  }

  if (status === 'NÃO IDENTIFICADA') inconsistencias.add('Situação fiscal não identificada')
  if (parsed.tipo === 'nfe' && !contingencia && /conting[êe]ncia|offline/i.test(statusOrigem)) {
    inconsistencias.add('Origem indica contingência, mas o tpEmis do XML não confirma')
  }
  if (parsed.protocoloDivergente) inconsistencias.add('Chave do protocolo diferente da chave do documento')
  if (status === 'AUTORIZADA' && !protocoloAutorizacao) {
    inconsistencias.add('Autorização registrada na origem, sem protocolo no XML')
  }
  const valorOriginalCentavos = centavos(parsed.valorOriginal)
  if (parsed.tipo === 'nfe' && valorOriginalCentavos === null) inconsistencias.add('vNF ausente ou inválido')
  const pendenciaAutorizacao = parsed.tipo === 'nfe' && !protocoloAutorizacao &&
    ['AUTORIZADA', 'CONTINGÊNCIA', emitidaSemAutorizacao, 'NÃO IDENTIFICADA', 'REJEITADA'].includes(status)
  const compoeFaturamento = valorOriginalCentavos !== null &&
    ['AUTORIZADA', 'CONTINGÊNCIA', emitidaSemAutorizacao].includes(status)

  return {
    status, statusOriginal: statusOrigem, contingencia: contingencia || status === 'CONTINGÊNCIA',
    protocoloAutorizacao, inutilizacaoConfirmada,
    compoeFaturamento, valorOriginalCentavos, valorFaturamentoCentavos: compoeFaturamento ? valorOriginalCentavos : 0,
    pendenciaAutorizacao, inconsistencias: [...inconsistencias]
  }
}
