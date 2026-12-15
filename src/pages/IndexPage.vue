<template>
  <q-page class="q-pa-md">
    <div class="row items-end q-col-gutter-md">
      <div class="col-12 col-md-3">
        <div class="text-caption text-grey-8 row items-center q-gutter-xs">
          <q-icon name="dns" size="18px" :color="!connectionsStore.loading && connectionsStore.connections.length === 0 ? 'negative' : undefined" />
          <span v-if="connectionsStore.loading">Carregando conexões...</span>
          <span v-else-if="connectionsStore.connections.length === 0" class="text-negative text-weight-medium">
            Nenhuma conexão configurada - Cadastre em
            <router-link to="/settings/connections" class="text-negative">conexões</router-link>
          </span>
          <span v-else>
            Consultando {{ connectionsStore.connections.length }} conexão(ões):
            {{ connectionsStore.connections.map(c => c.name).join(', ') }}
          </span>
        </div>
      </div>

      <div class="col-12 col-md-auto">
        <div class="row items-center no-wrap date-range-picker">
          <q-btn flat dense round icon="chevron_left" :disable="busy || autoRunning" @click="queryStore.shiftMonth(-1)">
            <q-tooltip>Mês anterior</q-tooltip>
          </q-btn>
          <q-btn flat dense no-caps :label="rangeLabel" :disable="busy || autoRunning" class="date-range-label">
            <!-- Período personalizado: um rascunho que só vale ao clicar em Aplicar
                 (clicar dentro do período já marcado não trava mais a seleção). -->
            <q-popup-proxy
              ref="datePopup"
              anchor="bottom left"
              self="top left"
              transition-show="scale"
              transition-hide="scale"
              @before-show="abrirRascunho"
            >
              <q-card>
                <div class="text-caption text-grey-8 q-px-md q-pt-sm">
                  Clique na data inicial e depois na data final.
                </div>
                <q-date
                  v-model="rascunho"
                  range
                  mask="YYYY-MM-DD"
                  today-btn
                  minimal
                  flat
                  :default-year-month="queryStore.dataInicial.slice(0, 7).replace('-', '/')"
                  @range-start="escolhendoFinal = true"
                  @range-end="escolhendoFinal = false"
                />
                <q-card-actions align="right" class="q-pt-none">
                  <span class="text-caption text-grey-8 q-mr-auto q-pl-sm">{{ rascunhoLabel }}</span>
                  <q-btn v-close-popup flat no-caps label="Cancelar" />
                  <q-btn v-close-popup unelevated no-caps color="primary" label="Aplicar" :disable="!rascunhoValido" @click="aplicarRascunho" />
                </q-card-actions>
              </q-card>
            </q-popup-proxy>
          </q-btn>
          <q-btn flat dense round icon="chevron_right" :disable="busy || autoRunning" @click="queryStore.shiftMonth(1)">
            <q-tooltip>Próximo mês</q-tooltip>
          </q-btn>
        </div>
      </div>

      <!-- Períodos prontos (a consulta roda sozinha ao escolher). -->
      <div class="col-12 col-md-auto">
        <q-btn-dropdown
          flat
          no-caps
          color="primary"
          icon="date_range"
          :label="presetAtivo?.label ?? 'Personalizado'"
          :disable="busy || autoRunning"
          class="period-presets"
        >
          <q-list dense style="min-width: 190px">
            <q-item
              v-for="p in periodPresets"
              :key="p.label"
              v-close-popup
              clickable
              :active="presetAtivo?.label === p.label"
              @click="aplicarPreset(p)"
            >
              <q-item-section>{{ p.label }}</q-item-section>
            </q-item>
            <q-separator />
            <q-item v-close-popup clickable :active="!presetAtivo" @click="abrirPersonalizado">
              <q-item-section>Personalizado</q-item-section>
              <q-item-section side><q-icon name="edit_calendar" size="18px" /></q-item-section>
            </q-item>
          </q-list>
        </q-btn-dropdown>
      </div>

      <div class="col-12 col-md-auto">
        <!-- A consulta é automática (ao abrir e ao mudar o período); este ícone
             só refaz a consulta do mesmo período (ex.: caixa que estava desligado). -->
        <q-btn
          flat
          round
          color="primary"
          icon="refresh"
          :loading="queryStore.querying || queryStore.validating"
          :disable="connectionsStore.connections.length === 0 || busy || autoRunning"
          aria-label="Consultar de novo"
          @click="consultarEValidar"
        >
          <q-tooltip>Consultar de novo</q-tooltip>
        </q-btn>
        <q-btn
          v-if="queryStore.rows.length"
          outline
          color="primary"
          icon="insights"
          label="Dashboard Gerencial"
          class="q-ml-sm"
          to="/dashboard"
        />
      </div>
    </div>

    <!-- Problemas da execução automática mensal: fica fixo até o usuário fechar. -->
    <!-- Multiempresa: outra empresa com envio mensal ao contador pendente. -->
    <q-banner v-if="otherPending.length" rounded class="bg-orange-1 text-orange-10 q-mt-md">
      <template #avatar><q-icon name="schedule_send" /></template>
      Envio mensal ao contador pendente em outra empresa:
      <b>{{ otherPending.map((p) => p.name).join(', ') }}</b>.
      <template #action>
        <q-btn
          v-for="p in otherPending"
          :key="p.id"
          flat
          no-caps
          :label="otherPending.length > 1 ? `Enviar ${p.name}` : 'Trocar e enviar agora'"
          :disable="busy || autoRunning"
          @click="runOtherProfile(p.id)"
        />
      </template>
    </q-banner>

    <q-banner v-if="autoRunProblems.length" rounded class="bg-negative text-white q-mt-md">
      <template #avatar><q-icon name="error" /></template>
      <div class="text-weight-medium">Envio mensal automático: houve problemas.</div>
      <ul class="q-my-xs q-pl-md">
        <li v-for="(problem, i) in autoRunProblems" :key="i">{{ problem }}</li>
      </ul>
      <div>
        {{ autoSendSuspended ? 'O envio automático não foi feito.' : '' }}
        O sistema tenta de novo sozinho nos próximos horários (8h, 11h, 14h, 17h e 20h) até conseguir.
        Você pode baixar as notas encontradas para conferência.
      </div>
      <template #action>
        <q-btn flat dense label="Fechar" @click="autoRunProblems = []" />
      </template>
    </q-banner>

    <q-banner v-if="hasSourceFailures" rounded class="bg-orange-1 text-brown-10 q-mt-md">
      O envio está bloqueado porque uma ou mais fontes estão inacessíveis. Corrija o acesso, consulte e audite novamente.
    </q-banner>

    <!-- Execução automática mensal concluída sem problemas: fecha sozinho em 120s (cancelável). -->
    <q-banner v-if="autoRunSuccess" rounded class="bg-positive text-white q-mt-md">
      <template #avatar><q-icon name="check_circle" /></template>
      <div class="text-weight-medium">Envio mensal automático concluído.</div>
      <div>{{ autoRunSuccess }}</div>
      <div v-if="autoCloseSeconds > 0" class="q-mt-xs">
        O sistema será fechado automaticamente em {{ autoCloseSeconds }} segundo(s).
      </div>
      <div v-else-if="waitingForUpdate" class="q-mt-xs">Aguardando a atualização antes de fechar.</div>
      <template v-if="autoCloseSeconds > 0 || waitingForUpdate" #action>
        <q-btn flat dense label="Cancelar fechamento" @click="cancelAutoClose(); autoRunSuccess = ''" />
        <q-btn flat dense label="Fechar agora" @click="quitApp" />
      </template>
    </q-banner>

    <div class="row items-center no-wrap filter-bar q-mt-md">
      <q-chip
        v-if="queryStore.groupFilter"
        removable
        dense
        color="primary"
        text-color="white"
        class="q-ml-sm"
        @remove="queryStore.clearGroupFilter"
      >
        Filtro: {{ queryStore.groupFilter.label }}
      </q-chip>

      <span class="text-caption text-grey-8 q-ml-sm text-no-wrap">
        {{ queryStore.count }} nota(s) encontrada(s)
      </span>

      <q-separator vertical inset class="q-mx-sm" />

      <span class="text-caption text-grey-8 text-no-wrap">
        {{ formatCurrency(queryStore.totalValor) }}
      </span>

      <q-separator vertical inset class="q-mx-sm" />

      <q-icon name="search" size="20px" class="text-grey-7" />
      <q-input
        v-model="searchText"
        dense
        borderless
        clearable
        class="col filter-search"
        placeholder="Pesquisar por número, série, chave ou valor total (R$)..."
      />

      <q-separator vertical inset class="q-mx-sm" />

      <span class="text-caption text-grey-8 q-mr-xs">Série:</span>
      <q-select
        v-model="filters.serie"
        :options="serieOptions"
        dense
        borderless
        emit-value
        map-options
        options-dense
        class="filter-select"
      />

      <q-separator vertical inset class="q-mx-sm" />

      <q-icon name="filter_list" size="18px" class="text-grey-7" />
      <span class="text-caption text-grey-8 q-mx-xs">Status:</span>
      <q-select
        v-model="filters.status"
        :options="statusOptions"
        dense
        borderless
        emit-value
        map-options
        options-dense
        class="filter-select"
      />

      <q-separator vertical inset class="q-mx-sm" />

      <span class="text-caption text-grey-8 q-mr-xs">Emissão:</span>
      <q-select
        v-model="filters.tpEmissao"
        :options="tpEmissaoOptions"
        dense
        borderless
        emit-value
        map-options
        options-dense
        class="filter-select q-mr-sm"
      />
    </div>

    <!-- Clique direito na tabela: escolher as colunas (inclusive dados do XML). -->
    <div class="relative-position">
    <q-menu context-menu touch-position>
      <q-list dense style="min-width: 260px; max-height: 70vh" class="scroll">
        <q-item-label header class="q-py-sm">Colunas da tabela</q-item-label>
        <template v-for="group in columnGroups" :key="group.label">
          <q-item-label header class="q-py-xs text-caption">{{ group.label }}</q-item-label>
          <q-item v-for="col in group.columns" :key="col.name" clickable dense @click="toggleColumn(col.name)">
            <q-item-section side>
              <q-checkbox :model-value="visibleColumns.includes(col.name)" dense @update:model-value="toggleColumn(col.name)" />
            </q-item-section>
            <q-item-section>{{ col.label }}</q-item-section>
          </q-item>
        </template>
        <q-separator />
        <q-item v-close-popup clickable dense @click="resetColumns">
          <q-item-section side><q-icon name="restart_alt" size="20px" /></q-item-section>
          <q-item-section>Restaurar colunas padrão</q-item-section>
        </q-item>
      </q-list>
    </q-menu>
    <q-table
      class="q-mt-sm notes-table"
      :rows="filteredRows"
      :columns="columns"
      :visible-columns="visibleColumns"
      row-key="chave"
      selection="multiple"
      v-model:selected="queryStore.selected"
      :loading="queryStore.querying"
      virtual-scroll
      :virtual-scroll-item-size="48"
      :rows-per-page-options="[0]"
      :pagination="{ rowsPerPage: 0 }"
      flat
      bordered
      dense
      sticky-header
    >
      <template #body-cell-dataEmissao="props">
        <q-td :props="props">{{ formatDate(props.value) }}</q-td>
      </template>

      <template #body-cell-valor="props">
        <q-td :props="props">{{ formatCurrency(props.value) }}</q-td>
      </template>

      <template #body-cell-xmlStatus="props">
        <q-td :props="props">
          <q-badge :color="String(props.value ?? '').toUpperCase() === 'DISPONÍVEL' ? 'positive' : 'grey'">
            {{ titulo(props.value) }}
          </q-badge>
        </q-td>
      </template>

      <template #body-cell-acoes="props">
        <q-td :props="props">
          <q-btn
            flat
            dense
            round
            icon="visibility"
            :disable="!props.row.xmlContent"
            @click="openDetail(props.row)"
          />
          <q-btn
            flat
            dense
            round
            icon="download"
            :disable="!props.row.xmlContent"
            @click="downloadOne(props.row)"
          />
        </q-td>
      </template>

      <template #bottom>
        <div class="row items-center full-width text-caption text-grey-8">
          <span class="text-no-wrap">{{ selectedCount }} selecionada(s)</span>
          <q-separator vertical inset class="q-mx-sm" />
          <span class="text-no-wrap">{{ formatCurrency(selectedTotal) }}</span>
        </div>
      </template>
    </q-table>
    </div>

    <NotaDetailDialog v-model="detailOpen" :row="detailRow" />

    <ValidationChecklist ref="validationRef" :disabled="busy || autoRunning" />

    <SendDialog
      v-model="sendDialogOpen"
      :note-count="selectedCount"
      :period-label="rangeLabel"
      @confirm="send"
    />

    <q-banner v-if="queryStore.validated && queryStore.unrecoveredGaps > 0" rounded class="bg-orange-1 text-orange-10 q-mt-md">
      <template #avatar><q-icon name="support_agent" color="warning" /></template>
      {{ gapsSupportMessage }}
    </q-banner>

    <div class="row items-center justify-end q-mt-md q-gutter-sm">
      <div v-if="lastSuccess" class="text-caption text-grey-8 row items-center no-wrap">
        <q-icon name="history" size="18px" class="q-mr-xs" />
        Último envio: {{ lastSuccessLabel }}
      </div>
      <div v-if="queryStore.validating" class="text-caption text-grey-8 row items-center no-wrap">
        <q-spinner size="16px" color="primary" class="q-mr-xs" />
        Validando as notas… aguarde para enviar ou baixar o .zip.
      </div>
      <!-- Botão desabilitado não dispara tooltip; o wrapper é quem recebe o hover. -->
      <div>
        <q-btn
          color="secondary"
          outline
          :icon="queryStore.uploaded ? 'check' : 'send'"
          :label="queryStore.uploaded ? 'Reenviar' : 'Enviar'"
          :loading="sending"
          :disable="busy || !queryStore.validated || autoRunning"
          @click="sendDialogOpen = true"
        />
        <q-tooltip v-if="!queryStore.validated">
          Aguarde a validação (roda sozinha depois da consulta): ela recupera notas
          faltantes, remove duplicadas e define quais notas entram no .zip.
        </q-tooltip>
        <q-tooltip v-else-if="queryStore.uploaded">
          Já enviado nesta validação. Reenviar usa o mesmo .zip, sem gerar os arquivos de novo.
        </q-tooltip>
      </div>
      <div>
        <q-btn
          color="primary"
          icon="folder_zip"
          label="Download"
          :loading="downloadingZip"
          :disable="busy || !queryStore.validated"
          @click="downloadZip"
        />
        <q-tooltip v-if="!queryStore.validated">
          Aguarde a validação (roda sozinha depois da consulta): ela recupera notas
          faltantes, remove duplicadas e define quais notas entram no .zip.
        </q-tooltip>
      </div>
    </div>

    <div class="row items-center justify-end q-mt-xs export-status">
      <template v-if="uploadProgress">
        <span class="text-caption q-mr-sm">{{ statusMessage }}</span>
        <q-linear-progress
          :value="uploadProgress.sent / uploadProgress.total"
          color="primary"
          rounded
          size="10px"
          class="upload-progress"
        />
      </template>
      <template v-else-if="statusMessage">
        <q-spinner-dots color="primary" size="20px" class="q-mr-xs" />
        <span class="text-caption">{{ statusMessage }}</span>
      </template>
      <template v-else-if="exportMessage">
        <div
          :class="!exportOk ? 'text-negative' : exportWarning ? 'text-warning' : 'text-positive'"
          class="text-caption export-message"
        >
          {{ exportMessage }}
        </div>
      </template>
    </div>
  </q-page>
</template>

<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useQuasar, date } from 'quasar'
import { useConnectionsStore } from '@/stores/connections-store'
import { useQueryStore } from '@/stores/query-store'
import { formatPhone } from '@/utils/validators'
import { useSettingsStore } from '@/stores/settings-store'
import { toPlain } from '@/utils/ipc'
import { defaultRecipients } from '@/utils/setup'
import NotaDetailDialog from '@/components/NotaDetailDialog.vue'
import ValidationChecklist from '@/components/ValidationChecklist.vue'
import SendDialog from '@/components/SendDialog.vue'

const $q = useQuasar()
const connectionsStore = useConnectionsStore()
const queryStore = useQueryStore()
const settingsStore = useSettingsStore()

// Contato da Software House (carregado pelo MainLayout) pro aviso de lacunas.
// Sem nome ou telefone cadastrados, a frase continua fazendo sentido.
const gapsSupportMessage = computed(() => {
  const { name, whatsapp } = settingsStore.softwareHouse ?? {}
  const phone = formatPhone(whatsapp)
  return 'Existem lacunas não recuperadas, entre em contato com a ' +
    (name?.trim() || 'Software House') +
    (phone ? ` no telefone ${phone}` : '') +
    ' para corrigir essas lacunas.'
})

const downloadingZip = ref(false)
const sending = ref(false)
const sendDialogOpen = ref(false)
const exportProgress = ref('')
const uploadProgress = ref(null)
const exportMessage = ref('')
const exportOk = ref(true)
const exportWarning = ref(false)
const detailOpen = ref(false)
const detailRow = ref(null)
const validationRef = ref(null)
const lastSuccess = ref(null)
// Execução automática mensal: o que falhou (conexão, pasta, lacuna sem XML)
// e se o envio automático deixou de ser feito por causa disso.
const autoRunProblems = ref([])
const autoSendSuspended = ref(false)
const autoRunning = ref(false)
const hasSourceFailures = computed(() => !!(queryStore.sourceErrors.length || queryStore.inaccessibleFolders.length))
const canSendCompleteBatch = computed(() => {
  const audit = queryStore.completeAudit
  if (!queryStore.validated || hasSourceFailures.value || !audit ||
      audit.dataInicial !== queryStore.dataInicial || audit.dataFinal !== queryStore.dataFinal) return false
  const selectedKeys = new Set(queryStore.selected.map(item => item.chave))
  return selectedKeys.size === audit.keys.length && audit.keys.every(key => selectedKeys.has(key))
})
let autoRequested = false
let stopAutoEvents
let alertTimer
// Execução automática sem problemas: mensagem de status e contagem regressiva
// pra fechar o app sozinho (0 = sem contagem / cancelada).
const AUTO_CLOSE_SECONDS = 120
const autoRunSuccess = ref('')
const autoCloseSeconds = ref(0)
const waitingForUpdate = ref(false)
let autoCloseTimer = null

function startAutoClose () {
  autoCloseSeconds.value = AUTO_CLOSE_SECONDS
  const timer = setInterval(async () => {
    autoCloseSeconds.value--
    if (autoCloseSeconds.value <= 0) {
      clearInterval(timer)
      waitingForUpdate.value = true
      try {
        await window.api.app.waitForPendingUpdate()
      } catch (err) {
        console.warn('Falha ao aguardar atualização:', err)
      }
      if (autoCloseTimer !== timer) return
      if (busy.value || autoRunning.value) cancelAutoClose()
      else quitApp()
    }
  }, 1000)
  autoCloseTimer = timer
}

function cancelAutoClose () {
  clearInterval(autoCloseTimer)
  autoCloseTimer = null
  autoCloseSeconds.value = 0
  waitingForUpdate.value = false
}

function quitApp () {
  cancelAutoClose()
  window.api.app.quit()
}

onBeforeUnmount(() => {
  cancelAutoClose()
  stopAutoEvents?.()
  clearInterval(alertTimer)
})

// O que o sistema está fazendo agora, exibido ao lado do loader embaixo
// dos botões. Vazio = ocioso (aí aparece o resultado da última exportação).
const statusMessage = computed(() => {
  if (uploadProgress.value) {
    const { sent, total } = uploadProgress.value
    return `Enviando .zip para a contabilidade... ${Math.floor((sent / total) * 100)}% ` +
      `(${formatMb(sent)} de ${formatMb(total)})`
  }
  if (downloadingZip.value || sending.value) return exportProgress.value || 'Preparando exportação...'
  if (queryStore.querying) return `Consultando ${connectionsStore.connections.length} conexão(ões)...`
  if (queryStore.validating) return 'Executando validação...'
  if (connectionsStore.loading) return 'Carregando conexões...'
  return ''
})
const busy = computed(() => statusMessage.value !== '')
// Atualização automática (MainLayout) não reinicia o app no meio de um trabalho.
watch([busy, () => autoRunning.value, () => sending.value], ([b, a, s]) => { queryStore.appBusy = b || a || s }, { immediate: true })

// "07/10/2026 14:32 (09/2026)": quando foi enviado e de qual período.
const lastSuccessLabel = computed(() => {
  const last = lastSuccess.value
  if (!last) return ''
  const when = date.formatDate(new Date(last.uploadedAt), 'DD/MM/YYYY HH:mm')
  const start = last.period?.dataInicial
  const end = last.period?.dataFinal
  if (!start) return when
  const sameMonth = start.slice(0, 7) === String(end ?? '').slice(0, 7)
  return sameMonth
    ? `${when} (${start.slice(5, 7)}/${start.slice(0, 4)})`
    : `${when} (${formatRangeDate(start)} a ${formatRangeDate(end)})`
})

const selectedCount = computed(() => queryStore.selected.length)
const selectedTotal = computed(() =>
  queryStore.selected.reduce((sum, row) => sum + (Number(row.valor) || 0), 0)
)

const columns = [
  { name: 'conexao', label: 'Conexão', field: 'conexao', align: 'left', sortable: true },
  { name: 'numero', label: 'Número', field: 'numero', align: 'left', sortable: true },
  { name: 'serie', label: 'Série', field: 'serie', align: 'left', sortable: true },
  { name: 'chave', label: 'Chave de Acesso', field: 'chave', align: 'left' },
  { name: 'dataEmissao', label: 'Emissão', field: 'dataEmissao', align: 'left', sortable: true },
  // Data/hora de autorização do protocolo da SEFAZ (dhRecbto), lida do XML.
  { name: 'autorizacao', label: 'Autorização', field: (row) => row.campos?.dataAutorizacao, align: 'left', sortable: true, format: (v) => formatDate(v) },
  // Valor Bruto: produtos + serviços do XML; sem XML, o valor da nota.
  { name: 'valor', label: 'Valor Bruto', field: (row) => row.campos?.valorBruto ?? row.valor, align: 'right', sortable: true },
  { name: 'tpEmissao', label: 'Tipo', field: 'tpEmissao', align: 'left', sortable: true, format: titulo },
  { name: 'status', label: 'Status', field: 'status', align: 'left', sortable: true, format: titulo },
  { name: 'xmlStatus', label: 'Xml Status', field: 'xmlStatus', align: 'left' },
]

// Colunas extras, lidas do XML de cada nota (row.campos, ver
// src-electron/lib/xmlFields.js). Escolhidas pelo clique direito na tabela.
const money = (v) => (v === null || v === undefined ? '' : formatCurrency(v))
const campo = (key) => (row) => row.campos?.[key]
function modeloPelaChave (chave) {
  const mod = String(chave ?? '').replace(/\D/g, '').slice(20, 22)
  return mod === '65' ? '65 NFCe' : mod === '55' ? '55 NFe' : ''
}
const xmlColumns = [
  // Modelo vem do XML; sem XML, sai da própria chave (posições 21-22).
  { name: 'x_modelo', label: 'Modelo', field: (row) => row.campos?.modelo || modeloPelaChave(row.chave), align: 'left', sortable: true },
  { name: 'x_versaoSistema', label: 'Versão do Sistema', field: campo('versaoSistema'), align: 'left', sortable: true },
  { name: 'x_formasPagamento', label: 'Forma Pagamento', field: campo('formasPagamento'), align: 'left', sortable: true },
  { name: 'x_mercadoria', label: 'Mercadoria', field: campo('mercadoria'), align: 'right', sortable: true, format: money },
  { name: 'x_servico', label: 'Serviço', field: campo('servico'), align: 'right', sortable: true, format: money },
  { name: 'x_troco', label: 'Troco', field: campo('troco'), align: 'right', sortable: true, format: money },
  { name: 'x_clienteDocumento', label: 'CPF/CNPJ', field: campo('clienteDocumento'), align: 'left', sortable: true, format: formatDocumento },
  { name: 'x_clienteNome', label: 'Nome Cliente', field: campo('clienteNome'), align: 'left', sortable: true },
  { name: 'x_cfops', label: 'CFOP', field: campo('cfops'), align: 'left', sortable: true },
  { name: 'x_ncms', label: 'NCM', field: campo('ncms'), align: 'left', sortable: true },
  { name: 'x_qtdItens', label: 'Qtd. Itens', field: campo('qtdItens'), align: 'right', sortable: true },
  { name: 'x_valorProdutos', label: 'Valor Produtos', field: campo('valorProdutos'), align: 'right', sortable: true, format: money },
  { name: 'x_desconto', label: 'Desconto', field: campo('desconto'), align: 'right', sortable: true, format: money },
  { name: 'x_frete', label: 'Frete', field: campo('frete'), align: 'right', sortable: true, format: money },
  { name: 'x_outrasDespesas', label: 'Outras Despesas', field: campo('outrasDespesas'), align: 'right', sortable: true, format: money },
  { name: 'x_baseIcms', label: 'Base ICMS', field: campo('baseIcms'), align: 'right', sortable: true, format: money },
  { name: 'x_icms', label: 'ICMS', field: campo('icms'), align: 'right', sortable: true, format: money },
  { name: 'x_pis', label: 'PIS', field: campo('pis'), align: 'right', sortable: true, format: money },
  { name: 'x_cofins', label: 'COFINS', field: campo('cofins'), align: 'right', sortable: true, format: money },
  { name: 'x_tributosAproximados', label: 'Tributos Aprox. (Lei 12.741)', field: campo('tributosAproximados'), align: 'right', sortable: true, format: money },
  { name: 'x_naturezaOperacao', label: 'Natureza da Operação', field: campo('naturezaOperacao'), align: 'left', sortable: true },
  { name: 'x_protocolo', label: 'Protocolo de Autorização', field: campo('protocolo'), align: 'left' },
  { name: 'x_codigoRetorno', label: 'Código SEFAZ', field: campo('codigoRetorno'), align: 'left', sortable: true },
  { name: 'x_motivoRetorno', label: 'Retorno SEFAZ', field: campo('motivoRetorno'), align: 'left' },
  { name: 'x_acrescimo', label: 'Acréscimo', field: campo('acrescimo'), align: 'right', sortable: true, format: money },
  { name: 'x_valorTotal', label: 'Valor Total', field: (row) => row.campos?.valorNota ?? row.valor, align: 'right', sortable: true, format: money },
  { name: 'x_totalPago', label: 'Valor Pago', field: campo('totalPago'), align: 'right', sortable: true, format: money },
  { name: 'x_icmsDesonerado', label: 'ICMS Desonerado', field: campo('icmsDesonerado'), align: 'right', sortable: true, format: money },
  { name: 'x_fcp', label: 'FCP', field: campo('fcp'), align: 'right', sortable: true, format: money },
  { name: 'x_baseIcmsSt', label: 'Base ICMS ST', field: campo('baseIcmsSt'), align: 'right', sortable: true, format: money },
  { name: 'x_icmsSt', label: 'ICMS ST', field: campo('icmsSt'), align: 'right', sortable: true, format: money },
  { name: 'x_fcpSt', label: 'FCP ST', field: campo('fcpSt'), align: 'right', sortable: true, format: money },
  { name: 'x_seguro', label: 'Seguro', field: campo('seguro'), align: 'right', sortable: true, format: money },
  { name: 'x_ii', label: 'Imposto de Importação', field: campo('ii'), align: 'right', sortable: true, format: money },
  { name: 'x_ipi', label: 'IPI', field: campo('ipi'), align: 'right', sortable: true, format: money },
  { name: 'x_ipiDevolvido', label: 'IPI Devolvido', field: campo('ipiDevolvido'), align: 'right', sortable: true, format: money },
  { name: 'x_valorServicosIss', label: 'Serviços (ISSQN)', field: campo('valorServicosIss'), align: 'right', sortable: true, format: money },
  { name: 'x_iss', label: 'ISS', field: campo('iss'), align: 'right', sortable: true, format: money },
  { name: 'x_finalidade', label: 'Finalidade', field: campo('finalidade'), align: 'left', sortable: true },
  { name: 'x_presenca', label: 'Presença', field: campo('presenca'), align: 'left', sortable: true },
  { name: 'x_consumidorFinal', label: 'Consumidor Final', field: campo('consumidorFinal'), align: 'left', sortable: true },
  { name: 'x_modalidadeFrete', label: 'Modalidade Frete', field: campo('modalidadeFrete'), align: 'left', sortable: true },
  { name: 'x_clienteEmail', label: 'Email Cliente', field: campo('clienteEmail'), align: 'left', sortable: true },
  { name: 'x_ambiente', label: 'Ambiente', field: campo('ambiente'), align: 'left', sortable: true },
  { name: 'x_informacoesAdicionais', label: 'Informações Adicionais', field: campo('informacoesAdicionais'), align: 'left' }
]
const actionsColumn = { name: 'acoes', label: 'Ações', field: 'acoes', align: 'center', required: true }
// Do XML, visíveis por padrão e logo depois do Valor: CPF/CNPJ do cliente
// (quando destacado na nota) e forma(s) de pagamento.
const XML_PADRAO = ['x_clienteDocumento', 'x_formasPagamento']
// Modelo (NF-e / NFC-e), também do XML: visível por padrão, logo depois da Série.
const XML_APOS_SERIE = ['x_modelo']
// Depois da Autorização: o número do protocolo.
const XML_APOS_AUTORIZACAO = ['x_protocolo']
// Depois do Valor Bruto: a conta da nota até o valor pago.
const XML_VALORES = ['x_desconto', 'x_acrescimo', 'x_valorTotal', 'x_totalPago']
const XML_FINAL = ['x_versaoSistema']
const XML_VISIVEIS = [...XML_APOS_SERIE, ...XML_APOS_AUTORIZACAO, ...XML_VALORES, ...XML_PADRAO, ...XML_FINAL]
const baseColumns = columns.splice(0)
const posSerie = baseColumns.findIndex((c) => c.name === 'serie') + 1
const posAutorizacao = baseColumns.findIndex((c) => c.name === 'autorizacao') + 1
const posValor = baseColumns.findIndex((c) => c.name === 'valor') + 1
const xmlCol = (name) => xmlColumns.find((c) => c.name === name)
const allColumns = [
  ...baseColumns.slice(0, posSerie),
  ...XML_APOS_SERIE.map(xmlCol),
  ...baseColumns.slice(posSerie, posAutorizacao),
  ...XML_APOS_AUTORIZACAO.map(xmlCol),
  ...baseColumns.slice(posAutorizacao, posValor),
  ...XML_VALORES.map(xmlCol),
  ...XML_PADRAO.map(xmlCol),
  ...baseColumns.slice(posValor),
  ...XML_FINAL.map(xmlCol),
  ...xmlColumns.filter((c) => !XML_VISIVEIS.includes(c.name)),
  actionsColumn
]
columns.push(...allColumns)
const columnGroups = [
  { label: 'Padrão', columns: allColumns.filter((c) => !c.name.startsWith('x_') && !c.required) },
  { label: 'Dados do XML', columns: xmlColumns }
]

// Colunas visíveis: lembradas neste computador. Padrão = as de sempre.
const COLUMNS_KEY = 'notas.colunasVisiveis'
const DEFAULT_VISIBLE = [...columnGroups[0].columns.map((c) => c.name), ...XML_VISIVEIS]
function loadVisibleColumns () {
  try {
    const saved = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? 'null')
    const known = new Set(allColumns.map((c) => c.name))
    if (Array.isArray(saved)) {
      const lista = saved.filter((name) => known.has(name))
      // Coluna padrão criada depois da escolha salva: entra visível uma vez.
      const vistas = JSON.parse(localStorage.getItem(COLUMNS_KEY + '.conhecidas') ?? '[]')
      for (const name of DEFAULT_VISIBLE) if (!vistas.includes(name) && !lista.includes(name)) lista.push(name)
      localStorage.setItem(COLUMNS_KEY + '.conhecidas', JSON.stringify(DEFAULT_VISIBLE))
      return lista
    }
  } catch { /* sem armazenamento: usa o padrão */ }
  return [...DEFAULT_VISIBLE]
}
const visibleColumns = ref(loadVisibleColumns())
watch(visibleColumns, (value) => {
  try { localStorage.setItem(COLUMNS_KEY, JSON.stringify(value)) } catch { /* ignora */ }
}, { deep: true })
function toggleColumn (name) {
  const list = visibleColumns.value
  visibleColumns.value = list.includes(name) ? list.filter((n) => n !== name) : [...list, name]
}
function resetColumns () {
  visibleColumns.value = [...DEFAULT_VISIBLE]
}

function formatRangeDate (iso) {
  if (!iso) return ''
  return date.formatDate(date.extractDate(iso, 'YYYY-MM-DD'), 'DD/MM/YYYY')
}

// Períodos prontos ao lado das datas.
function isoLocal (d) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}
const periodPresets = computed(() => {
  const hoje = new Date()
  const dia = (offset) => { const d = new Date(hoje); d.setDate(d.getDate() + offset); return isoLocal(d) }
  const y = hoje.getFullYear()
  const m = hoje.getMonth()
  return [
    { label: 'Hoje', from: dia(0), to: dia(0) },
    { label: 'Ontem', from: dia(-1), to: dia(-1) },
    { label: 'Últimos 7 dias', from: dia(-6), to: dia(0) },
    { label: 'Mês atual', from: isoLocal(new Date(y, m, 1)), to: dia(0) },
    { label: 'Mês anterior', from: isoLocal(new Date(y, m - 1, 1)), to: isoLocal(new Date(y, m, 0)) },
    { label: 'Ano atual', from: `${y}-01-01`, to: dia(0) },
    { label: 'Ano anterior', from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }
  ]
})
const presetAtivo = computed(() => periodPresets.value.find((p) =>
  p.from === queryStore.dataInicial && p.to === queryStore.dataFinal) ?? null)
function aplicarPreset (p) {
  queryStore.dataInicial = p.from
  queryStore.dataFinal = p.to
}
const datePopup = ref(null)
function abrirPersonalizado () {
  datePopup.value?.show()
}

const rangeLabel = computed(() => `${formatRangeDate(queryStore.dataInicial)} - ${formatRangeDate(queryStore.dataFinal)}`)

// Rascunho do período personalizado (QDate manda null ao começar uma nova
// seleção dentro do período atual, uma data só no 1º clique e {from, to} no 2º).
// Abre vazio: 1º clique = data inicial, 2º = data final (com o período atual
// marcado, o 1º clique desmarcaria em vez de começar a seleção).
const rascunho = ref(null)
const escolhendoFinal = ref(false)
function abrirRascunho () {
  rascunho.value = null
  escolhendoFinal.value = false
}
const rascunhoNormalizado = computed(() => {
  const v = rascunho.value
  if (!v) return null
  return typeof v === 'string' ? { from: v, to: v } : v
})
const rascunhoValido = computed(() => !!rascunhoNormalizado.value?.from && !!rascunhoNormalizado.value?.to)
const rascunhoLabel = computed(() => {
  const v = rascunhoNormalizado.value
  if (escolhendoFinal.value) return 'Agora escolha a data final'
  return v ? `${formatRangeDate(v.from)} a ${formatRangeDate(v.to)}` : 'Escolha a data inicial'
})
function aplicarRascunho () {
  const v = rascunhoNormalizado.value
  if (!v) return
  queryStore.dataInicial = v.from
  queryStore.dataFinal = v.to
}

const searchText = ref('')
const filters = reactive({
  serie: null,
  status: null,
  tpEmissao: null
})

function uniqueValues (field) {
  const values = new Set()
  for (const row of queryStore.rows) {
    if (row[field] !== null && row[field] !== undefined && row[field] !== '') {
      values.add(row[field])
    }
  }
  return [...values].sort()
}

const serieOptions = computed(() => {
  const distinct = uniqueValues('serie')
  return [
    { label: `Todas as Séries (${distinct.length})`, value: null },
    ...distinct.map((v) => ({ label: `Série ${v}`, value: v }))
  ]
})

const statusOptions = computed(() => {
  const distinct = uniqueValues('status')
  return [
    { label: 'Todas as Situações', value: null },
    ...distinct.map((v) => ({ label: titulo(v), value: v }))
  ]
})

const tpEmissaoOptions = computed(() => {
  const distinct = uniqueValues('tpEmissao')
  return [
    { label: 'Todas as Emissões', value: null },
    ...distinct.map((v) => ({ label: titulo(String(v)), value: v }))
  ]
})

const filteredRows = computed(() => {
  const search = String(searchText.value ?? '').trim().toLowerCase()
  const groupChaves = queryStore.groupFilter?.chaves

  return queryStore.rows.filter((row) => {
    if (groupChaves && !groupChaves.includes(row.chave)) return false
    if (filters.serie !== null && row.serie !== filters.serie) return false
    if (filters.status !== null && row.status !== filters.status) return false
    if (filters.tpEmissao !== null && row.tpEmissao !== filters.tpEmissao) return false

    if (!search) return true
    return (
      String(row.numero ?? '').toLowerCase().includes(search) ||
      String(row.serie ?? '').toLowerCase().includes(search) ||
      String(row.chave ?? '').toLowerCase().includes(search) ||
      formatCurrency(row.valor).toLowerCase().includes(search)
    )
  })
})

function formatCurrency (value) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value ?? 0)
}

// Mostra a emissão como foi gravada pelo PDV, sem converter pro fuso da
// máquina (mesma regra do relatório .xlsx). Do banco vem um Date cujo horário
// gravado está nos campos UTC, por isso o toISOString; do XML vem o texto do
// dhEmi, que já traz o horário local da emissão antes do offset.
// Texto em maiúsculas (ex.: AUTORIZADA, NORMAL, DISPONÍVEL) mostrado só com a
// inicial maiúscula de cada palavra; "de/da/do/e/em" ficam minúsculos e
// siglas conhecidas continuam em maiúsculas. Só na tela: o valor original
// segue igual para validação, filtros e envio.
const SIGLAS = new Set(['PIX', 'XML', 'NF-E', 'NFC-E', 'ICMS', 'ST', 'FCP', 'IPI', 'ISS', 'CNPJ', 'CPF', 'SEFAZ', 'EPEC'])
const MINUSCULAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'no', 'na', 'nos', 'nas', 'ao', 'para', 'com', 'por', 'a', 'o'])
function titulo (value) {
  if (typeof value !== 'string' || !value.trim()) return value
  return value.toLowerCase().split(/(\s+|\/|-)/).map((parte, i) => {
    if (!parte.trim() || parte === '/' || parte === '-') return parte
    if (SIGLAS.has(parte.toUpperCase())) return parte.toUpperCase()
    if (i > 0 && MINUSCULAS.has(parte)) return parte
    return parte.charAt(0).toUpperCase() + parte.slice(1)
  }).join('')
}

// CPF/CNPJ com máscara (CNPJ alfanumérico também); vazio quando não destacado.
function formatDocumento (value) {
  const d = String(value ?? '').toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (d.length === 11) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
  if (d.length === 14) return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`
  return d
}

function formatDate (value) {
  if (!value) return ''
  if (value instanceof Date && Number.isNaN(value.getTime())) return ''
  const text = value instanceof Date ? value.toISOString() : String(value)
  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}:\d{2}))?/)
  if (!match) return ''
  const [, year, month, day, time] = match
  return `${day}/${month}/${year}${time ? `, ${time}` : ''}`
}

// Devolve os problemas da consulta (conexões ou pastas de NF-e avulsa que
// falharam). Com `silent` (execução automática) eles não viram toast: quem
// chamou mostra no aviso fixo.
// Consulta automática: ao abrir a tela e 1 s depois da última mudança de
// período (cliques seguidos na seta viram uma consulta só). Não repete um
// período que já está consultado (ex.: voltando do dashboard, ou depois do
// envio mensal automático, que muda o período sozinho).
let autoQueryTimer = null
let autoQueryPending = false
function periodoJaConsultado () {
  const p = queryStore.consultedPeriod
  return !!p && p.dataInicial === queryStore.dataInicial && p.dataFinal === queryStore.dataFinal
}
function agendarConsultaAutomatica () {
  clearTimeout(autoQueryTimer)
  autoQueryTimer = setTimeout(() => {
    if (!connectionsStore.connections.length || periodoJaConsultado()) return
    if (busy.value || autoRunning.value || queryStore.validating) {
      autoQueryPending = true
      return
    }
    void consultarEValidar()
  }, 1000)
}
watch(() => [queryStore.dataInicial, queryStore.dataFinal], agendarConsultaAutomatica)
watch(() => busy.value || autoRunning.value || queryStore.validating, (ocupado) => {
  if (!ocupado && autoQueryPending) {
    autoQueryPending = false
    agendarConsultaAutomatica()
  }
})
onBeforeUnmount(() => clearTimeout(autoQueryTimer))

// Consulta e, havendo notas, já valida/audita em seguida (o botão "Validar
// novamente" continua para refazer a validação).
async function consultarEValidar () {
  const errors = await runQuery()
  const falhouTudo = !queryStore.rows.length && errors.length
  if (queryStore.rows.length && !falhouTudo) await validationRef.value?.run(false)
}

async function runQuery ({ silent = false } = {}) {
  try {
    const errors = (await queryStore.run(silent)) ?? []
    if (queryStore.sourceNotices.length && !silent) {
      $q.notify({ type: 'info', multiLine: true, timeout: 10000, message: queryStore.sourceNotices.join('\n') })
    }
    if (errors.length && !silent) {
      $q.notify({
        type: 'warning',
        multiLine: true,
        message: `${errors.length} fonte(s) falharam e ficaram de fora da consulta:\n${errors.join('\n')}`
      })
    }
    return errors
  } catch (err) {
    const message = err.message ?? String(err)
    if (!silent) $q.notify({ type: 'negative', message })
    return [message]
  }
}

function openDetail (row) {
  detailRow.value = row
  detailOpen.value = true
}

async function downloadOne (row) {
  try {
    const result = await window.api.export.downloadOne(toPlain(row))
    exportOk.value = result.ok
    exportWarning.value = false
    exportMessage.value = result.ok ? `Arquivo salvo em ${result.path}` : result.message
  } catch (err) {
    exportOk.value = false
    exportMessage.value = err.message ?? String(err)
  }
}

async function downloadZip () {
  downloadingZip.value = true
  exportProgress.value = ''
  exportMessage.value = ''
  exportWarning.value = false
  const unsubscribe = window.api.export.onProgress((message) => { exportProgress.value = message })
  try {
    const period = {
      dataInicial: queryStore.dataInicial,
      dataFinal: queryStore.dataFinal,
      collectionDate: queryStore.collectionDate
    }
    const result = await window.api.export.downloadZip(toPlain(queryStore.selected), period)
    exportOk.value = result.ok
    if (!result.ok) {
      exportMessage.value = result.message
    } else {
      exportMessage.value = `Arquivo salvo em ${result.path} (${result.fileCount} XML(s) + relatório)`
    }
  } catch (err) {
    exportOk.value = false
    exportMessage.value = err.message ?? String(err)
  } finally {
    unsubscribe()
    downloadingZip.value = false
  }
}

function formatMb (bytes) {
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`
}

// Gera o .zip (mesmo fluxo do "Baixar .zip") e envia pro storage da SoftBR.
// Depois de enviado, o botão vira "Reenviar" e manda o mesmo .zip já gerado
// (até validar ou consultar de novo). `emails` vem do diálogo de envio (email do contador, editável por envio).
async function send (emails, { automatic = false } = {}) {
  if (busy.value || !queryStore.validated) return
  if (automatic && !canSendCompleteBatch.value) {
    exportOk.value = false
    exportMessage.value = 'O envio automático exige o lote completo, validado e selecionado para o período atual.'
    return
  }
  sending.value = true
  exportProgress.value = ''
  uploadProgress.value = null
  exportMessage.value = ''
  exportWarning.value = false
  const unsubscribeProgress = window.api.export.onProgress((message) => { exportProgress.value = message })
  const unsubscribeUpload = window.api.export.onUploadProgress((progress) => { uploadProgress.value = progress })
  try {
    const period = {
      dataInicial: queryStore.dataInicial,
      dataFinal: queryStore.dataFinal,
      collectionDate: queryStore.collectionDate
    }
    const result = await window.api.export.sendZip(
      toPlain(queryStore.selected),
      period,
      emails,
      toPlain(queryStore.uploaded),
      automatic
    )
    exportOk.value = result.ok
    if (!result.ok) {
      exportMessage.value = result.message
    } else {
      queryStore.uploaded = { path: result.path, fileCount: result.fileCount }
      lastSuccess.value = result.lastSuccess ?? lastSuccess.value
      exportMessage.value = result.emailError
        ? `Arquivo enviado (${result.fileCount} XML(s) + relatório), mas o email não foi enviado: ` +
          `${result.emailError} Cópia salva em ${result.path}`
        : `Enviado: link de download mandado para ${emails.join(', ')} ` +
          `(${result.fileCount} XML(s) + relatório). Cópia salva em ${result.path}`
      exportWarning.value = !!result.emailError
    }
  } catch (err) {
    exportOk.value = false
    exportMessage.value = err.message ?? String(err)
  } finally {
    unsubscribeProgress()
    unsubscribeUpload()
    uploadProgress.value = null
    sending.value = false
  }
}

// Abertura pela tarefa agendada (dias 1 a 3, ver menu Contador):
// consulta e valida o mês anterior inteiro. Com "Enviar sem revisar" ligado,
// já envia pro email do contador; senão para e espera o usuário clicar em "Enviar".
// "Série 1: 120, 121 · Série 2: 45" — limitado pra não estourar o aviso.
function describeGaps (gaps, max = 20) {
  const bySerie = new Map()
  for (const { serie, numero } of gaps.slice(0, max)) {
    if (!bySerie.has(serie)) bySerie.set(serie, [])
    bySerie.get(serie).push(numero)
  }
  const text = [...bySerie].map(([serie, numeros]) => `Série ${serie}: ${numeros.join(', ')}`).join(' · ')
  return gaps.length > max ? `${text} (e mais ${gaps.length - max})` : text
}

async function runMonthlyAuto (period, sourceErrors) {
  const accountant = await window.api.settings.getAccountant()
  autoRunProblems.value = []
  autoSendSuspended.value = !!accountant?.sendWithoutReview

  if (connectionsStore.connections.length === 0) {
    sourceErrors.push('Nenhuma conexão configurada.')
    autoRunProblems.value.push(...sourceErrors)
    return
  }

  queryStore.dataInicial = period.dataInicial
  queryStore.dataFinal = period.dataFinal
  sourceErrors.push(...await runQuery({ silent: true }))
  autoRunProblems.value.push(...sourceErrors)
  if (queryStore.lastError) return

  const result = await validationRef.value.run(true)
  if (!result) {
    const message = 'A validação não foi concluída.'
    sourceErrors.push(message)
    autoRunProblems.value.push(message)
    return
  }
  for (const folder of result.inaccessibleFolders ?? []) {
    sourceErrors.push(`Pasta de busca "${folder}": pasta não encontrada ou sem acesso`)
  }
  if (result.naoRecuperados?.length) {
    const message = `${result.naoRecuperados.length} nota(s) faltando na sequência não foram encontradas nas pastas: ` +
      describeGaps(result.naoRecuperados)
    sourceErrors.push(message)
  }
  const folderGaps = (result.nfeFolderValidation ?? []).reduce((total, row) => total + row.lacunas.length, 0)
  if (folderGaps) sourceErrors.push(`${folderGaps} lacuna(s) nas pastas de NF-e avulsas.`)
  if (result.invalid?.length) sourceErrors.push(`${result.invalid.length} XML(s) corrompido(s) ou ausente(s).`)
  if (!result.finalItems.length) sourceErrors.push('O lote validado não contém XMLs.')
  autoRunProblems.value = [...sourceErrors]
  // Com problema, não envia sozinho mesmo com "Enviar sem revisar": o .zip
  // sairia sem as notas da conexão/pasta que falhou. O resultado do email de
  // problemas (enviado pela própria validação) só entra no aviso que já vai
  // aparecer — sozinho, ele não é motivo pra segurar o envio.
  if (autoRunProblems.value.length) {
    const problemsEmail = result.problemsEmail
    if (problemsEmail?.sent) {
      autoRunProblems.value.push(`Relatório dos problemas enviado por email para ${problemsEmail.to.join(', ')}.`)
    } else if (problemsEmail?.message && !problemsEmail.skipped) {
      autoRunProblems.value.push(problemsEmail.message)
    }
    return
  }

  // Contador é o destinatário principal; empresa e Software House (se houver) vão junto, como cópia.
  const email = String(accountant?.email ?? '').trim()
  if (accountant?.sendWithoutReview && email) {
    await send(await defaultRecipients(), { automatic: true })
    if (exportOk.value && !exportWarning.value) {
      autoRunSuccess.value = exportMessage.value
      startAutoClose()
    } else if (exportOk.value) {
      // Arquivo enviado, só o email falhou: não fecha sozinho, o usuário precisa ver.
      autoSendSuspended.value = false
      autoRunProblems.value.push(exportMessage.value)
      sourceErrors.push(exportMessage.value)
    } else {
      autoRunProblems.value.push(`O envio falhou: ${exportMessage.value}`)
      sourceErrors.push(`O envio falhou: ${exportMessage.value}`)
    }
    return
  }

  if (accountant?.sendWithoutReview) sourceErrors.push('O contador não tem email cadastrado.')
  $q.notify({
    type: 'info',
    timeout: 0,
    closeBtn: 'OK',
    message: accountant?.sendWithoutReview
      ? `Envio mensal: ${rangeLabel.value} consultado e validado, mas o contador não tem email. ` +
        'Revise e clique em "Enviar".'
      : `Envio mensal: ${rangeLabel.value} consultado e validado. Revise e clique em "Enviar".`
  })
}

function showClosingAlert (alert) {
  if (!alert) return
  if (alert.sent) {
    autoRunProblems.value.push('Relatório final enviado à Software House.')
  } else if (alert.message && !alert.skipped && !autoRunProblems.value.includes(alert.message)) {
    autoRunProblems.value.push(alert.message)
  }
}

// Multiempresa: envio mensal pendente em outras empresas (aviso com botão).
const otherPending = ref([])
async function loadOtherPending () {
  try {
    otherPending.value = await window.api.profiles.otherPending()
  } catch {
    otherPending.value = []
  }
}
async function runOtherProfile (id) {
  await window.api.profiles.runForProfile(id)
  window.location.hash = '#/'
  window.location.reload()
}

async function checkMonthlyAuto () {
  void loadOtherPending()
  if (autoRunning.value || busy.value) {
    autoRequested = true
    return
  }
  autoRequested = false
  autoRunning.value = true
  try {
    const result = await window.api.app.consumeAutoRun()
    showClosingAlert(result?.alert)
    if (!result?.period) return
    const errors = []
    try {
      await runMonthlyAuto(result.period, errors)
    } catch (err) {
      errors.push(err.message ?? String(err))
      throw err
    } finally {
      showClosingAlert(await window.api.app.finishAutoRun(errors))
    }
  } catch (err) {
    autoRunProblems.value.push(err.message ?? String(err))
  } finally {
    autoRunning.value = false
    if (autoRequested && !busy.value) void checkMonthlyAuto()
  }
}

watch(busy, (value) => {
  if (!value && autoRequested && !autoRunning.value) void checkMonthlyAuto()
})

onMounted(async () => {
  lastSuccess.value = await window.api.export.getLastSuccess()
  await connectionsStore.load()
  stopAutoEvents = window.api.app.onAutoRunRequested(checkMonthlyAuto)
  alertTimer = setInterval(checkMonthlyAuto, 15 * 60_000)
  await checkMonthlyAuto()
  // Sem envio automático em andamento: já consulta o período da tela.
  if (!autoRunning.value) agendarConsultaAutomatica()
})
</script>

<style scoped>
.notes-table {
  height: 50vh;
}

.notes-table :deep(.q-table__middle) {
  height: 100%;
}

.notes-table :deep(thead tr th) {
  position: sticky;
  top: 0;
  z-index: 1;
  background-color: #fff;
}

.export-status {
  min-height: 24px;
}

.upload-progress {
  width: 240px;
}

.export-message {
  max-width: 100%;
  overflow-x: auto;
  white-space: nowrap;
}

.date-range-picker {
  background: #f0f0f0;
  border-radius: 8px;
  padding: 0 2px;
}

.date-range-label {
  min-width: 170px;
}

.filter-bar {
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 8px;
  background: #fafafa;
  padding: 4px 0;
}

.filter-search :deep(input) {
  font-size: 0.9rem;
}

.filter-select {
  min-width: 160px;
}

.filter-select :deep(.q-field__control) {
  min-height: 32px;
}
</style>

