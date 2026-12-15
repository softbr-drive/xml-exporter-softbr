import { defineStore, acceptHMRUpdate } from 'pinia'
import { ref } from 'vue'
import { date } from 'quasar'

function todayIso () {
  return date.formatDate(new Date(), 'YYYY-MM-DD')
}

export const useQueryStore = defineStore('query', () => {
  // Abre em "Hoje" (consulta rápida); o usuário muda o período se quiser.
  const dataInicial = ref(todayIso())
  const dataFinal = ref(todayIso())

  const rows = ref([])
  const selected = ref([])
  const count = ref(0)
  const totalValor = ref(0)
  const querying = ref(false)
  // Avisos da consulta que não impedem o envio (ex.: caixa fora do ar coberto pelo acervo).
  // Tela de notas no meio de consulta/validação/envio: a atualização automática espera.
  const appBusy = ref(false)
  const sourceNotices = ref([])
  const lastError = ref('')
  // Fontes (conexões) que falharam na última consulta e ficaram de fora: a
  // validação repassa pro email de problemas.
  const sourceErrors = ref([])
  const inaccessibleFolders = ref([])
  const collectionDate = ref('emission')
  const groupFilter = ref(null)
  // O .zip só pode ser baixado depois de rodar "Validar / Auditar" sobre o
  // resultado da consulta atual; uma nova consulta exige validar de novo.
  const validating = ref(false)
  const validated = ref(false)
  // Depois de enviado pra contabilidade guarda o .zip gerado ({ path, fileCount })
  // pra reenviar o mesmo arquivo sem gerar tudo de novo. Zera ao validar ou
  // consultar outra vez, já que o conteúdo do .zip deixa de valer.
  const uploaded = ref(null)
  // Lacunas que a última validação não conseguiu recuperar (NFC-e e NF-e
  // avulsa): mostra o aviso pra contatar a Software House. Zera junto com
  // `validated`.
  const unrecoveredGaps = ref(0)
  const completeAudit = ref(null)
  const consultedPeriod = ref(null)

  // Cada clique em "Consultar" gera um token novo. Se o usuário mudar o
  // período e consultar de novo antes da primeira resposta chegar, a
  // resposta do clique antigo (de outro período) é descartada ao chegar —
  // senão ela sobrescreveria/misturaria o resultado do clique mais recente.
  let requestToken = 0

  function setGroupFilter (label, chaves) {
    groupFilter.value = { label, chaves }
  }

  function clearGroupFilter () {
    groupFilter.value = null
  }

  // Desloca o período em `delta` meses a partir do início do período atual
  // (ex.: -1 vai pro mês anterior, +1 pro seguinte), sempre ajustando pro
  // mês cheio — é o que os botões "<" / ">" do seletor de período usam.
  function shiftMonth (delta) {
    const anchor = date.extractDate(dataInicial.value, 'YYYY-MM-DD')
    // Um dia só (ex.: "Hoje"): as setas andam de dia em dia.
    if (dataInicial.value === dataFinal.value) {
      const dia = date.formatDate(date.addToDate(anchor, { days: delta }), 'YYYY-MM-DD')
      dataInicial.value = dia
      dataFinal.value = dia
      return
    }
    const shifted = date.addToDate(anchor, { months: delta })
    dataInicial.value = date.formatDate(date.startOfDate(shifted, 'month'), 'YYYY-MM-DD')
    dataFinal.value = date.formatDate(date.endOfDate(shifted, 'month'), 'YYYY-MM-DD')
  }

  async function run (automatic = false) {
    const token = ++requestToken

    querying.value = true
    lastError.value = ''
    sourceErrors.value = []
    sourceNotices.value = []
    inaccessibleFolders.value = []
    groupFilter.value = null
    validated.value = false
    uploaded.value = null
    unrecoveredGaps.value = 0
    completeAudit.value = null
    consultedPeriod.value = null
    // Limpa a tabela imediatamente: o resultado é sempre a consulta do
    // período atual, nunca um acúmulo do período anterior.
    rows.value = []
    selected.value = []
    count.value = 0
    totalValor.value = 0
    try {
      const period = { dataInicial: dataInicial.value, dataFinal: dataFinal.value }
      const result = await window.api.query.run({ ...period, automatic })
      if (token !== requestToken) return [] // resposta de uma consulta já superada

      rows.value = result.rows
      consultedPeriod.value = period
      count.value = result.count
      totalValor.value = result.totalValor
      // todas as notas vêm pré-selecionadas por padrão
      selected.value = [...result.rows]
      sourceErrors.value = result.errors ?? []
      sourceNotices.value = result.notices ?? []
      collectionDate.value = result.collectionDate ?? 'emission'
      return sourceErrors.value
    } catch (err) {
      if (token !== requestToken) return []

      lastError.value = err.message ?? String(err)
      rows.value = []
      selected.value = []
      count.value = 0
      totalValor.value = 0
      throw err
    } finally {
      if (token === requestToken) querying.value = false
    }
  }

  return {
    dataInicial,
    dataFinal,
    rows,
    selected,
    count,
    totalValor,
    querying,
    lastError,
    sourceNotices,
    appBusy,
    sourceErrors,
    inaccessibleFolders,
    collectionDate,
    groupFilter,
    validating,
    validated,
    uploaded,
    unrecoveredGaps,
    completeAudit,
    consultedPeriod,
    setGroupFilter,
    clearGroupFilter,
    shiftMonth,
    run
  }
})

if (import.meta.hot) {
  import.meta.hot.accept(acceptHMRUpdate(useQueryStore, import.meta.hot))
}
