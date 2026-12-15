<template>
  <q-page class="q-pa-md column no-wrap pagina-notas" :style-fn="alturaPagina">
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
            <q-tooltip>{{ umDia ? 'Dia anterior' : 'Mês anterior' }}</q-tooltip>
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
            <q-tooltip>{{ umDia ? 'Próximo dia' : 'Próximo mês' }}</q-tooltip>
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
        {{ uniqueRows.length }} nota(s) encontrada(s)
      </span>

      <q-separator vertical inset class="q-mx-sm" />

      <span class="text-caption text-grey-8 text-no-wrap">
        {{ formatCurrency(totalSemDuplicadas) }}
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

    <!-- Filtros por coluna em uso e as ferramentas da tabela. -->
    <div class="row items-center q-mt-sm q-gutter-xs table-toolbar">
      <q-chip
        v-for="f in filtrosAtivos"
        :key="f.name"
        removable
        dense
        color="blue-1"
        text-color="primary"
        icon="filter_alt"
        @remove="limparFiltro(f.name)"
      >
        {{ f.label }}: "{{ f.valor }}"
      </q-chip>
      <q-space />
      <q-btn flat dense no-caps color="primary" icon="settings" label="Personalizar colunas" @click="customizerOpen = true" />
      <q-btn-dropdown flat dense no-caps color="primary" icon="file_download" label="Exportar" :disable="!filteredRows.length || exportingGrid">
        <q-list dense style="min-width: 170px">
          <q-item v-close-popup clickable @click="exportarGrade('xlsx')">
            <q-item-section avatar><q-icon name="grid_on" color="positive" /></q-item-section>
            <q-item-section>Excel (.xlsx)</q-item-section>
          </q-item>
          <q-item v-close-popup clickable @click="exportarGrade('csv')">
            <q-item-section avatar><q-icon name="description" color="grey-8" /></q-item-section>
            <q-item-section>CSV (.csv)</q-item-section>
          </q-item>
          <q-item v-close-popup clickable @click="exportarGrade('pdf')">
            <q-item-section avatar><q-icon name="picture_as_pdf" color="negative" /></q-item-section>
            <q-item-section>PDF (.pdf)</q-item-section>
          </q-item>
        </q-list>
        <q-tooltip>Exporta o que está na tela: filtros, ordem e colunas escolhidas.</q-tooltip>
      </q-btn-dropdown>
    </div>

    <!-- Clique direito na tabela também abre "Personalizar colunas". -->
    <div class="col relative-position area-tabela" @contextmenu.prevent="customizerOpen = true">
    <q-table
      ref="tableRef"
      v-model:pagination="pagination"
      class="notes-table"
      :class="{ 'tem-fixas': temFixas }"
      :table-style="{ tableLayout: 'fixed', width: tableWidth + 'px', minWidth: '100%' }"
      :rows="filteredRows"
      :columns="columns"
      :row-key="chaveLinha"
      selection="multiple"
      v-model:selected="queryStore.selected"
      :loading="queryStore.querying"
      virtual-scroll
      :virtual-scroll-item-size="36"
      :rows-per-page-options="[0]"
      flat
      bordered
      dense
      sticky-header
    >
      <template #header-cell="props">
        <q-th :props="props" class="th-redimensiona">
          <span class="ellipsis">{{ props.col.label }}</span>
          <span
            v-if="props.col.name !== 'acoes'"
            class="col-resize"
            title="Arraste para mudar a largura"
            @mousedown.stop.prevent="startResize(props.col.name, $event)"
            @click.stop
          />
        </q-th>
      </template>

      <template #body-cell-situacao="props">
        <q-td :props="props">
          <q-badge :color="corSituacao(props.value)" :label="props.value" />
        </q-td>
      </template>

      <template #body-cell-xmlStatus="props">
        <q-td :props="props">
          <q-badge :color="props.value === 'Disponível' ? 'positive' : 'grey'">{{ props.value }}</q-badge>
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
        <div class="full-width text-caption text-grey-9 totais">
          <div class="row items-center q-gutter-x-md">
            <span class="text-no-wrap"><b>{{ selectedCount }}</b> selecionada(s) · {{ formatCurrency(selectedTotal) }}</span>
            <q-separator vertical />
            <span class="text-no-wrap">Documentos: <b>{{ totais.documentos }}</b></span>
            <span class="text-no-wrap text-positive">Autorizados: <b>{{ totais.autorizados }}</b></span>
            <span class="text-no-wrap text-negative">Cancelados: <b>{{ totais.cancelados }}</b></span>
            <span class="text-no-wrap">Inutilizações: <b>{{ totais.inutilizadas }}</b></span>
            <span class="text-no-wrap text-orange-9">Contingência: <b>{{ totais.contingencia }}</b></span>
            <span class="text-no-wrap">Pendentes: <b>{{ totais.pendentes }}</b></span>
          </div>
          <div class="row items-center q-gutter-x-md q-mt-xs">
            <span class="text-no-wrap">Autorizado vigente: <b class="text-positive">{{ formatCurrency(totais.valorAutorizado) }}</b></span>
            <span class="text-no-wrap">Cancelado: <b class="text-negative">{{ formatCurrency(totais.valorCancelado) }}</b></span>
            <span class="text-no-wrap">Descontos: <b>{{ formatCurrency(totais.descontos) }}</b></span>
            <q-separator vertical />
            <span v-for="imp in totais.impostosLista" :key="imp.label" class="text-no-wrap">
              {{ imp.label }}: <b>{{ formatCurrency(imp.valor) }}</b>
            </span>
          </div>
        </div>
      </template>
    </q-table>
    </div>

    <ColumnCustomizer v-model="customizerOpen" :prefs="prefs" />

    <NotaDetailDialog v-model="detailOpen" :row="detailRow" />


    <SendDialog
      v-model="sendDialogOpen"
      :note-count="selectedCount"
      :period-label="rangeLabel"
      @confirm="send"
    />

    <!-- Logs: validação e relatório de sequência, escondidos até clicar no
         botão Logs da barra de baixo. Continua montado (a validação roda
         sozinha depois de cada consulta). -->
    <div v-show="logsOpen" class="logs-painel">
      <div class="row items-center q-px-md q-py-sm logs-topo">
        <q-icon name="receipt_long" size="22px" color="primary" class="q-mr-sm" />
        <div class="text-subtitle1">Logs</div>
        <q-space />
        <q-btn flat round dense icon="close" @click="logsOpen = false" />
      </div>
      <div class="logs-corpo q-pa-md">
        <div v-if="!validationRef?.temConteudo" class="text-grey-7">Nenhuma validação ainda. Ela roda sozinha depois de cada consulta.</div>
        <ValidationChecklist ref="validationRef" :disabled="busy || autoRunning" />
        <q-banner v-if="queryStore.validated && queryStore.unrecoveredGaps > 0" rounded class="bg-orange-1 text-orange-10 q-mt-md">
          <template #avatar><q-icon name="support_agent" color="warning" /></template>
          {{ gapsSupportMessage }}
        </q-banner>
      </div>
    </div>

    <!-- ENVIAR e DOWNLOAD ficam fixos na barra de baixo da janela. -->
    <Teleport defer to="#footer-acoes">
      <div class="full-width row items-center no-wrap">
      <q-btn
        :outline="!logsAlerta"
        :unelevated="logsAlerta"
        no-caps
        :color="logsAlerta ? 'negative' : 'primary'"
        :icon="logsAlerta ? 'error' : 'receipt_long'"
        label="Logs"
        :class="{ 'logs-pisca': logsAlerta && !logsOpen }"
        @click="logsOpen = !logsOpen"
      >
        <q-spinner v-if="validationRef?.running" size="14px" class="q-ml-sm" />
        <q-tooltip>{{ logsAlerta ? 'A validação encontrou erros ou divergências. Clique para ver.' : 'Validação e relatório de sequência' }}</q-tooltip>
      </q-btn>
      <q-space />
      <div class="row items-center no-wrap q-gutter-sm">
      <div class="row items-center justify-end no-wrap q-gutter-sm">
        <div v-if="lastSuccess" class="text-caption text-grey-8 row items-center no-wrap">
          <q-icon name="history" size="18px" class="q-mr-xs" />
          Último envio: {{ lastSuccessLabel }}
        </div>
        <div v-if="queryStore.validating" class="text-caption row items-center no-wrap auditoria-rodape">
          <q-icon name="radar" size="18px" class="auditoria-rodape-icone q-mr-xs" />
          <span class="auditoria-rodape-texto">Fique tranquilo, nossa IA está realizando uma auditoria avançada da integridade dos dados fiscais e tributários...</span>
          <q-tooltip>Fique tranquilo, nossa IA está realizando uma auditoria avançada da integridade dos dados fiscais e tributários... Aguarde terminar para enviar ou baixar o .zip.</q-tooltip>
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

      <div class="row items-center no-wrap export-status">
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
        <template v-else-if="statusMessage && !queryStore.validating">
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
      </div>
      </div>
    </Teleport>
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
import ColumnCustomizer from '@/components/ColumnCustomizer.vue'
import {
  COLUMN_MAP, loadPrefs, savePrefs, orderedVisible, widthOf, displayValue, sortValue, compareValues,
  situacaoFiscal, totalizar, semDuplicadas, formatCurrency, titulo
} from '@/utils/notaColumns'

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
  if (queryStore.validating) return 'Fique tranquilo, nossa IA está realizando uma auditoria avançada da integridade dos dados fiscais e tributários...'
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

// Colunas: catálogo em utils/notaColumns.js; o que aparece, a ordem, largura,
// colunas fixas, ordenação e filtros por coluna ficam salvos neste computador
// ("Personalizar colunas").
const prefs = reactive(loadPrefs())
watch(prefs, (value) => savePrefs(JSON.parse(JSON.stringify(value))), { deep: true })
const customizerOpen = ref(false)
const logsOpen = ref(false)
const logsAlerta = computed(() => !!validationRef.value?.temProblema)
const tableRef = ref(null)
const SELECAO_PX = 42

const visibleNames = computed(() => orderedVisible(prefs))
const ACOES_PX = 96
const columns = computed(() => {
  // Ações (ver/baixar) é a primeira coluna, logo depois da seleção.
  let left = SELECAO_PX + ACOES_PX
  const cols = visibleNames.value.map((name) => {
    const def = COLUMN_MAP[name]
    const w = widthOf(prefs, name)
    const pinned = prefs.pinned.includes(name)
    const base = `width:${w}px;min-width:${w}px;max-width:${w}px;`
    const sticky = pinned ? `position:sticky;left:${left}px;` : ''
    if (pinned) left += w
    return {
      name,
      label: def.label,
      field: (row) => row,
      format: (row) => displayValue(def, row),
      align: def.align ?? (def.type === 'money' || def.type === 'number' ? 'right' : 'left'),
      sortable: true,
      sort: (a, b) => compareValues(sortValue(def, a), sortValue(def, b)),
      style: base + sticky,
      headerStyle: base + sticky,
      classes: pinned ? 'col-fixa' : '',
      headerClasses: pinned ? 'col-fixa' : ''
    }
  })
  const acoesStyle = `width:${ACOES_PX}px;min-width:${ACOES_PX}px;max-width:${ACOES_PX}px;` +
    (temFixas.value ? `position:sticky;left:${SELECAO_PX}px;` : '')
  cols.unshift({
    name: 'acoes',
    label: 'Ações',
    field: 'acoes',
    align: 'center',
    required: true,
    style: acoesStyle,
    headerStyle: acoesStyle,
    classes: temFixas.value ? 'col-fixa' : '',
    headerClasses: temFixas.value ? 'col-fixa' : ''
  })
  return cols
})
const tableWidth = computed(() => SELECAO_PX + ACOES_PX + visibleNames.value.reduce((sum, n) => sum + widthOf(prefs, n), 0))
const temFixas = computed(() => visibleNames.value.some((n) => prefs.pinned.includes(n)))

// Ordenação da tabela ligada à preferência salva.
const pagination = computed({
  get: () => ({ rowsPerPage: 0, sortBy: visibleNames.value.includes(prefs.sort.by) ? prefs.sort.by : null, descending: !!prefs.sort.desc }),
  set: (p) => { if (p.sortBy) prefs.sort = { by: p.sortBy, desc: !!p.descending } }
})

// Largura arrastando a borda direita do título da coluna.
function startResize (name, event) {
  const startX = event.clientX
  const startW = widthOf(prefs, name)
  const move = (e) => {
    prefs.widths = { ...prefs.widths, [name]: Math.min(800, Math.max(40, Math.round(startW + e.clientX - startX))) }
  }
  const up = () => {
    window.removeEventListener('mousemove', move)
    window.removeEventListener('mouseup', up)
  }
  window.addEventListener('mousemove', move)
  window.addEventListener('mouseup', up)
}

const filtrosAtivos = computed(() => Object.entries(prefs.filters)
  .filter(([name, v]) => v && COLUMN_MAP[name])
  .map(([name, v]) => ({ name, label: COLUMN_MAP[name].label, valor: v })))
function limparFiltro (name) {
  const f = { ...prefs.filters }
  delete f[name]
  prefs.filters = f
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
const umDia = computed(() => queryStore.dataInicial === queryStore.dataFinal)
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

// Situação fiscal e tipo de emissão como aparecem nas colunas.
const tipoEmissaoDe = (row) => displayValue(COLUMN_MAP.tpEmissao, row)
const distintos = (fn) => [...new Set(uniqueRows.value.map(fn).filter(Boolean))].sort()
const statusOptions = computed(() => [
  { label: 'Todas as Situações', value: null },
  ...distintos(situacaoFiscal).map((v) => ({ label: v, value: v }))
])

const tpEmissaoOptions = computed(() => [
  { label: 'Todas as Emissões', value: null },
  ...distintos(tipoEmissaoDe).map((v) => ({ label: v, value: v }))
])

// Uma linha por documento (mesma chave de duas fontes aparece uma vez).
const uniqueRows = computed(() => semDuplicadas(queryStore.rows))
const totalSemDuplicadas = computed(() => uniqueRows.value.reduce((sum, row) => sum + (Number(row.valor) || 0), 0))

const filteredRows = computed(() => {
  const search = String(searchText.value ?? '').trim().toLowerCase()
  const groupChaves = queryStore.groupFilter?.chaves
  const porColuna = filtrosAtivos.value.map((f) => [COLUMN_MAP[f.name], f.valor.toLowerCase()])

  return uniqueRows.value.filter((row) => {
    if (groupChaves && !groupChaves.includes(row.chave)) return false
    if (filters.serie !== null && row.serie !== filters.serie) return false
    if (filters.status !== null && situacaoFiscal(row) !== filters.status) return false
    if (filters.tpEmissao !== null && tipoEmissaoDe(row) !== filters.tpEmissao) return false
    for (const [def, valor] of porColuna) {
      if (!displayValue(def, row).toLowerCase().includes(valor)) return false
    }

    if (!search) return true
    return (
      String(row.numero ?? '').toLowerCase().includes(search) ||
      String(row.serie ?? '').toLowerCase().includes(search) ||
      String(row.chave ?? '').toLowerCase().includes(search) ||
      formatCurrency(row.valor).toLowerCase().includes(search)
    )
  })
})

// Totalizadores do rodapé (seguem os filtros).
const totais = computed(() => totalizar(filteredRows.value))

// Altura da página = janela menos cabeçalho e barra de baixo.
const alturaPagina = (offset) => ({ height: `calc(100vh - ${offset}px)`, minHeight: 'unset' })

// Inutilização não tem chave: identifica pela conexão, série e número.
const chaveLinha = (row) => row.chave || `${row.conexao}|${row.serie}|${row.numero}|${row.status}`

const CORES_SITUACAO = { Autorizada: 'positive', Cancelada: 'negative', Denegada: 'deep-orange', Rejeitada: 'red-4', Inutilizada: 'grey-7', Pendente: 'orange-8' }
const corSituacao = (s) => CORES_SITUACAO[s] ?? 'grey'

// Exportar a grade como está na tela: linhas filtradas, na ordem da tabela,
// só as colunas visíveis (na ordem e largura escolhidas).
const exportingGrid = ref(false)
async function exportarGrade (formato) {
  const linhas = tableRef.value?.filteredSortedRows ?? filteredRows.value
  const nomes = visibleNames.value
  const defs = nomes.map((n) => COLUMN_MAP[n])
  const t = totais.value
  const payload = {
    formato,
    titulo: `Notas fiscais - ${rangeLabel.value}`,
    empresa: settingsStore.company?.name || settingsStore.company?.razaoSocial || '',
    colunas: defs.map((d) => ({ label: d.label, type: d.type ?? 'text', width: widthOf(prefs, d.name) })),
    linhas: linhas.map((row) => defs.map((d) => {
      if (d.type === 'money' || d.type === 'number') {
        const v = d.value(row)
        const n = Number(v)
        return v === null || v === '' || v === undefined || !Number.isFinite(n) ? null : n
      }
      return displayValue(d, row)
    })),
    totais: [
      `Documentos: ${t.documentos} · Autorizados: ${t.autorizados} · Cancelados: ${t.cancelados} · ` +
        `Inutilizações: ${t.inutilizadas} · Contingência: ${t.contingencia} · Pendentes: ${t.pendentes}`,
      `Autorizado vigente: ${formatCurrency(t.valorAutorizado)} · Cancelado: ${formatCurrency(t.valorCancelado)} · ` +
        `Descontos: ${formatCurrency(t.descontos)} · ` + t.impostosLista.map((i) => `${i.label}: ${formatCurrency(i.valor)}`).join(' · ')
    ],
    nomeArquivo: `notas-${queryStore.dataInicial}-a-${queryStore.dataFinal}`
  }
  exportingGrid.value = true
  try {
    const res = await window.api.export.exportGrid(toPlain(payload))
    if (res?.ok) $q.notify({ type: 'positive', message: `Exportado: ${res.path}` })
    else if (res?.message && res.message !== 'Operação cancelada.') $q.notify({ type: 'negative', message: res.message })
  } catch (err) {
    $q.notify({ type: 'negative', message: `Não foi possível exportar: ${err.message}` })
  } finally {
    exportingGrid.value = false
  }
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
/* A tela cabe na janela: a tabela ocupa o espaço que sobra e só ela rola. */
.pagina-notas {
  overflow: auto;
}
.area-tabela {
  min-height: 220px;
}
.notes-table {
  height: 100%;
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

.notes-table :deep(td) {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.notes-table :deep(th:first-child),
.notes-table :deep(td:first-child) {
  width: 42px;
  min-width: 42px;
}

/* Colunas fixadas: ficam paradas à esquerda ao rolar para o lado. */
.notes-table :deep(td.col-fixa) {
  z-index: 1;
  background: #fff;
}
.notes-table :deep(th.col-fixa) {
  z-index: 3;
}
.notes-table.tem-fixas :deep(td:first-child) {
  position: sticky;
  left: 0;
  z-index: 1;
  background: #fff;
}
.notes-table.tem-fixas :deep(th:first-child) {
  position: sticky;
  left: 0;
  z-index: 3;
}
.notes-table :deep(tr.selected td.col-fixa),
.notes-table.tem-fixas :deep(tr.selected td:first-child) {
  background: #e8e8e8;
}

.th-redimensiona {
  position: relative;
}
.col-resize {
  position: absolute;
  top: 0;
  right: 0;
  width: 7px;
  height: 100%;
  cursor: col-resize;
}
.col-resize:hover {
  background: rgba(25, 118, 210, 0.35);
}

.totais {
  line-height: 1.6;
}

.export-status {
  min-height: 24px;
}

.upload-progress {
  width: 240px;
}

.export-message {
  max-width: 45vw;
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
.logs-painel {
  position: fixed;
  left: 16px;
  right: 16px;
  bottom: 60px;
  max-height: calc(100vh - 140px);
  z-index: 2000;
  display: flex;
  flex-direction: column;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.25);
}
.logs-topo {
  border-bottom: 1px solid rgba(0, 0, 0, 0.12);
}
.logs-corpo {
  overflow: auto;
}

/* Botão Logs piscando em vermelho quando há erro ou divergência. */
.logs-pisca {
  animation: logs-pisca 1s ease-in-out infinite;
}
@keyframes logs-pisca {
  0%, 100% { box-shadow: 0 0 0 0 rgba(193, 0, 21, 0.7); opacity: 1; }
  50% { box-shadow: 0 0 0 8px rgba(193, 0, 21, 0); opacity: 0.55; }
}

/* Auditoria rodando na barra de baixo: pulsa de leve. */
.auditoria-rodape {
  color: #1565c0;
  font-weight: 500;
  animation: auditoria-rodape-brilho 2.2s ease-in-out infinite;
}
.auditoria-rodape-texto {
  max-width: 46vw;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.auditoria-rodape-icone {
  animation: auditoria-rodape-gira 3s linear infinite;
}
@keyframes auditoria-rodape-brilho {
  0%, 100% { opacity: 1; }
  50% { opacity: .55; }
}
@keyframes auditoria-rodape-gira { to { transform: rotate(360deg); } }
</style>

