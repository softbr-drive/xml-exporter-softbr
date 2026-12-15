<template>
  <!-- Dashboard Gerencial: painel escuro estilo cockpit, separado em abas
       (Faturamento, Financeiro, Fiscal, Estatísticas). Usa as notas já
       consultadas na tela de notas. -->
  <q-page :style-fn="pageHeight" class="column no-wrap dash">
    <header class="dash-header">
      <div class="row items-center no-wrap dash-title">
        <q-btn flat dense round icon="arrow_back" color="grey-5" to="/" aria-label="Voltar para as notas" />
        <div class="q-ml-sm">
          <div class="dash-kicker">TOTVS Food Xml</div>
          <h1 class="dash-h1">Dashboard Gerencial</h1>
        </div>
      </div>

      <nav class="dash-tabs" aria-label="Abas do dashboard">
        <button
          v-for="t in TABS"
          :key="t.id"
          type="button"
          class="dash-tab"
          :class="{ ativo: tab === t.id }"
          @click="tab = t.id"
        >
          <q-icon :name="t.icon" size="18px" />{{ t.label }}
        </button>
      </nav>

      <div class="dash-empresa">
        <!-- Demonstração: o Dashboard Gerencial fica aberto só por alguns segundos. -->
        <template v-if="demo && restante > 0">
          <div class="dash-demo" role="timer" :aria-label="`Demonstração: ${restante} segundos`">
            <q-icon name="timer" size="16px" />Demonstração · {{ restante }}s
          </div>
          <q-btn flat dense no-caps no-wrap color="amber-5" icon="lock_open" label="Liberar" @click="liberarAbrir">
            <q-tooltip>Liberar o Dashboard Gerencial desta empresa (login do suporte)</q-tooltip>
          </q-btn>
        </template>
        <div class="text-right">
          <div class="dash-empresa-nome">{{ empresa }}</div>
          <div class="dash-empresa-sub">{{ periodLabel }}<template v-if="k.vendas"> · {{ int(k.vendas) }} vendas</template></div>
        </div>
        <span class="dash-led" aria-hidden="true" />
      </div>
    </header>

    <q-scroll-area class="col" :thumb-style="thumbStyle" :bar-style="barStyle">
      <main class="dash-main">
        <section v-if="!rows.length" class="dash-card text-center q-pa-xl">
          <q-icon name="insights" size="56px" color="blue-4" />
          <div class="text-h6 q-mt-sm">Nenhuma nota consultada ainda.</div>
          <div class="dash-muted q-mt-xs">Escolha o período na tela de notas; o dashboard mostra o resultado da consulta.</div>
          <q-btn class="q-mt-md" color="primary" unelevated no-caps label="Ir para a tela de notas" to="/" />
        </section>

        <!-- ============ FATURAMENTO ============ -->
        <template v-else-if="tab === 'faturamento'">
          <div class="grade g4">
            <kpi-tile label="Faturamento" :value="money(k.faturamento)" sub="notas autorizadas do período" :color="C.blue" :spark="d.porDia.map((p) => p.value)" />
            <kpi-tile label="Vendas" :value="int(k.vendas)" :sub="`${dec(k.diasComVenda ? k.vendas / k.diasComVenda : 0)} por dia em média`" :color="C.aqua" :spark="d.porDia.map((p) => p.count)" />
            <kpi-tile label="Ticket médio" :value="money(k.ticketMedio)" :sub="`maior venda ${money(k.maiorVenda)}`" :color="C.orange" />
            <kpi-tile label="Melhor dia" :value="money(k.melhorDia?.value ?? 0)" :sub="k.melhorDia ? `${k.melhorDia.title} · ${k.melhorDia.count} vendas` : 'sem vendas'" :color="C.violet" />
          </div>
          <div class="grade g3">
            <gauge-card
              label="Média diária x melhor dia"
              :fraction="k.melhorDia?.value ? k.mediaDiaria / k.melhorDia.value : 0"
              :display="pct(k.melhorDia?.value ? k.mediaDiaria / k.melhorDia.value : 0, 0)"
              :sub="`${money(k.mediaDiaria)} de ${money(k.melhorDia?.value ?? 0)}`"
              :color="C.blue"
            />
            <gauge-card
              label="Ritmo de vendas"
              :fraction="recordeVendas ? vendasDia / recordeVendas : 0"
              :display="`${dec(vendasDia)}/dia`"
              :sub="`recorde: ${recordeVendas} vendas num dia`"
              :color="C.aqua"
              :max-label="String(recordeVendas)"
            />
            <gauge-card
              label="Notas autorizadas"
              :fraction="k.documentos ? k.autorizadas / k.documentos : 0"
              :display="pct(k.documentos ? k.autorizadas / k.documentos : 0, 0)"
              :sub="`${int(k.autorizadas)} de ${int(k.documentos)} documentos`"
              :color="C.good"
              :bands="[[0.9, C.crit], [0.98, C.warn], [1, C.good]]"
            />
          </div>
          <section class="dash-card">
            <card-title titulo="Faturamento diário" sub="Cada ponto é um dia; a linha tracejada é a média dos dias com venda" />
            <e-chart :option="diarioOption" :height="260" />
          </section>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Faturamento por hora" :sub="k.horaPico ? `Pico às ${k.horaPico.label}: ${money(k.horaPico.value)}` : ''" />
              <e-chart :option="horaOption" :height="230" />
            </section>
            <section class="dash-card">
              <card-title titulo="Faturamento por dia da semana" :sub="melhorSemana ? `${melhorSemana.label} é o dia mais forte: ${money(melhorSemana.value)}` : ''" />
              <e-chart :option="semanaOption" :height="230" />
            </section>
          </div>
        </template>

        <!-- ============ FINANCEIRO ============ -->
        <template v-else-if="tab === 'financeiro'">
          <div class="grade g4">
            <kpi-tile label="Recebido" :value="money(recebido)" sub="já sem o troco" :color="C.blue" />
            <kpi-tile label="Meios eletrônicos" :value="money(k.eletronico)" :sub="`cartões, PIX e afins · ${pct(fracFat(k.eletronico))}`" :color="C.aqua" />
            <kpi-tile label="Dinheiro" :value="money(dinheiro)" :sub="`troco devolvido ${money(k.troco)}`" :color="C.yellow" />
            <kpi-tile label="Fiado / a receber" :value="money(fiado)" :sub="fiado ? 'crédito loja e pagamento futuro' : 'nenhuma venda a prazo'" :color="C.magenta" />
          </div>
          <div class="grade g3">
            <gauge-card label="Meios eletrônicos" :fraction="fracFat(k.eletronico)" :display="pct(fracFat(k.eletronico), 0)" sub="cartão, PIX e afins sobre o total" :color="C.aqua" />
            <gauge-card
              label="Vendas a prazo"
              :fraction="fracFat(fiado)"
              :display="pct(fracFat(fiado), 0)"
              :sub="`${money(fiado)} a receber`"
              :color="C.magenta"
              :bands="[[0.1, C.good], [0.25, C.warn], [1, C.crit]]"
            />
            <gauge-card
              label="Descontos concedidos"
              :fraction="fracFat(k.descontos) * 5"
              :display="pct(fracFat(k.descontos), 2)"
              :sub="`${money(k.descontos)} no período`"
              :color="C.orange"
              max-label="20%"
              :bands="[[0.25, C.good], [0.6, C.warn], [1, C.crit]]"
            />
          </div>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Formas de pagamento" sub="Valor recebido, % do total e quantidade de pagamentos" />
              <h-bars :items="pagamentoBars" />
            </section>
            <section class="dash-card">
              <card-title titulo="Ticket médio por forma de pagamento" sub="Quanto cada cliente gasta, em média, em cada forma" />
              <e-chart :option="ticketFormaOption" :height="250" />
            </section>
          </div>
          <section class="dash-card">
            <card-title titulo="Recebimentos por dia" sub="Cada barra é um dia, dividida pelas formas de pagamento" />
            <e-chart :option="recebimentosDiaOption" :height="260" />
          </section>
          <section class="dash-card">
            <card-title titulo="Composição do valor das vendas" sub="Do valor bruto até o total das notas" />
            <div class="grade g5 composicao">
              <div><div class="dash-muted">Bruto (produtos e serviços)</div><div class="num">{{ money(k.bruto) }}</div></div>
              <div><div class="dash-muted">− Descontos</div><div class="num" :style="{ color: C.orange }">{{ money(k.descontos) }}</div></div>
              <div><div class="dash-muted">+ Acréscimos e frete</div><div class="num">{{ money(k.acrescimos + k.frete) }}</div></div>
              <div><div class="dash-muted">= Total das notas</div><div class="num" :style="{ color: C.aqua }">{{ money(k.faturamento) }}</div></div>
              <div><div class="dash-muted">Troco devolvido</div><div class="num">{{ money(k.troco) }}</div></div>
            </div>
          </section>
        </template>

        <!-- ============ FISCAL ============ -->
        <template v-else-if="tab === 'fiscal'">
          <div class="grade g5">
            <kpi-tile label="Documentos" :value="int(k.documentos + k.inutilizadas)" :sub="docsSub" :color="C.blue" />
            <kpi-tile label="Autorizadas" :value="int(k.autorizadas)" :sub="`${pct(k.documentos ? k.autorizadas / k.documentos : 0, 0)} dos documentos`" :color="C.good" />
            <kpi-tile label="Contingência" :value="int(k.contingencia)" :sub="`${pct(k.documentos ? k.contingencia / k.documentos : 0)} dos documentos`" :color="C.warn" />
            <kpi-tile label="Inutilizadas" :value="int(k.inutilizadas)" sub="números inutilizados" :color="C.violet" />
            <kpi-tile label="Canceladas" :value="int(k.canceladas)" :sub="`${money(k.valorCanceladas)} cancelado`" :color="C.crit" />
          </div>
          <div class="grade g3">
            <gauge-card
              label="Carga tributária aproximada"
              :fraction="fracFat(k.tributos) / 0.4"
              :display="pct(fracFat(k.tributos))"
              :sub="`${money(k.tributos)} · Lei 12.741`"
              :color="C.orange"
              max-label="40%"
            />
            <gauge-card
              label="Emissão em contingência"
              :fraction="(k.documentos ? k.contingencia / k.documentos : 0) / 0.2"
              :display="pct(k.documentos ? k.contingencia / k.documentos : 0)"
              sub="ideal: abaixo de 5%"
              :color="C.warn"
              max-label="20%"
              :bands="[[0.25, C.good], [0.6, C.warn], [1, C.crit]]"
            />
            <gauge-card
              label="Tempo médio de autorização"
              :fraction="k.tempoAutMedio != null ? Math.min(1, Math.max(0, k.tempoAutMedio) / 30) : 0"
              :display="k.tempoAutMedio == null ? '—' : k.tempoAutMedio < 1 ? 'menos de 1 s' : `${dec(k.tempoAutMedio)} s`"
              :sub="k.tempoAutMedio != null && k.tempoAutMedio < 0 ? 'relógio do caixa adiantado em relação à SEFAZ' : 'da emissão até o protocolo da SEFAZ'"
              :color="C.blue"
              max-label="30 s"
              :bands="[[0.2, C.good], [0.5, C.warn], [1, C.crit]]"
            />
          </div>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Situação dos documentos" sub="Quantidade por situação fiscal" />
              <h-bars :items="situacaoBars" />
            </section>
            <section class="dash-card">
              <card-title titulo="Tributos destacados nas notas" :sub="d.impostos.length ? 'Soma dos tributos das notas autorizadas' : 'Nenhum tributo destacado no XML (ex.: Simples Nacional): confira com o contador'" />
              <h-bars :items="tributoBars" />
            </section>
          </div>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Vendas por CFOP" sub="Valor vendido por código fiscal de operação" />
              <h-bars :items="cfopBars" />
            </section>
            <section class="dash-card">
              <card-title titulo="NCM: os maiores" sub="Valor vendido por classificação fiscal da mercadoria" />
              <h-bars :items="ncmBars" />
            </section>
          </div>
        </template>

        <!-- ============ ESTATÍSTICAS ============ -->
        <template v-else>
          <div class="grade g4">
            <kpi-tile label="Clientes identificados" :value="pct(k.vendas ? k.identificados / k.vendas : 0)" :sub="`${int(k.identificados)} vendas com CPF/CNPJ`" :color="C.aqua" />
            <kpi-tile label="Itens por venda" :value="dec(k.itensPorVenda)" :sub="`${int(k.itens)} itens no período`" :color="C.blue" />
            <kpi-tile label="Produtos diferentes" :value="int(d.produto.length)" sub="vendidos ao menos uma vez" :color="C.violet" />
            <kpi-tile label="Ticket mediano" :value="money(k.ticketMediano)" sub="metade das vendas fica abaixo disso" :color="C.orange" />
          </div>
          <section class="dash-card">
            <card-title titulo="Mapa de calor: quando o cliente compra" sub="Quantidade de vendas por dia da semana e hora; quanto mais claro, mais movimento" />
            <div v-if="horasCalor.length" class="calor" :style="{ gridTemplateColumns: `44px repeat(${horasCalor.length}, minmax(0, 1fr))` }">
              <div />
              <div v-for="h in horasCalor" :key="`h${h}`" class="calor-h">{{ h }}h</div>
              <template v-for="(linha, di) in d.calor" :key="`d${di}`">
                <div class="calor-d">{{ NOMES_SEMANA[di] }}</div>
                <div
                  v-for="h in horasCalor"
                  :key="`c${di}-${h}`"
                  class="calor-c"
                  :style="corCalor(linha[h])"
                  :title="`${NOMES_SEMANA[di]}, ${h}h: ${linha[h]} venda(s)`"
                >{{ linha[h] || '' }}</div>
              </template>
            </div>
          </section>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Vendas por faixa de valor" sub="Quantas vendas caem em cada faixa de ticket" />
              <e-chart :option="faixaOption" :height="250" />
            </section>
            <section class="dash-card">
              <card-title titulo="Produtos que mais faturam" sub="Os 10 maiores do período, por valor vendido" />
              <h-bars :items="produtoBars" />
            </section>
          </div>
          <div class="grade g2">
            <section class="dash-card">
              <card-title titulo="Faturamento por caixa" sub="Por conexão (caixa) de onde vieram as notas" />
              <h-bars :items="caixaBars" />
            </section>
            <section class="dash-card">
              <card-title titulo="Produtos mais vendidos em quantidade" sub="Os 10 com mais unidades vendidas" />
              <h-bars :items="produtoQtdBars" />
            </section>
          </div>
        </template>

        <div v-if="rows.length" class="dash-rodape">
          Considera as notas autorizadas da consulta atual; canceladas, inutilizadas e pendentes ficam de fora do faturamento.
          Pagamentos já descontam o troco.
          <template v-if="k.semXml"> {{ k.semXml }} nota(s) sem XML legível não entraram.</template>
        </div>
      </main>
    </q-scroll-area>
    <support-login-dialog v-model="loginOpen" @unlocked="liberar" />
  </q-page>
</template>

<script setup>
import { computed, ref, h, defineComponent, onMounted, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { formatPhone } from '@/utils/validators'
import '@fontsource/space-grotesk/500.css'
import '@fontsource/space-grotesk/600.css'
import { useQueryStore } from '@/stores/query-store'
import { useSettingsStore } from '@/stores/settings-store'
import { buildDashboard, topN, NOMES_SEMANA } from '@/utils/dashboard'
import EChart from '@/components/dashboard/EChart.vue'
import GaugeCard from '@/components/dashboard/GaugeCard.vue'
import SupportLoginDialog from '@/components/SupportLoginDialog.vue'

const queryStore = useQueryStore()
const settingsStore = useSettingsStore()
const rows = computed(() => queryStore.rows ?? [])
const d = computed(() => buildDashboard(rows.value))
const k = computed(() => d.value.kpi)

const TABS = [
  { id: 'faturamento', label: 'Faturamento', icon: 'bar_chart' },
  { id: 'financeiro', label: 'Financeiro', icon: 'account_balance_wallet' },
  { id: 'fiscal', label: 'Fiscal', icon: 'receipt_long' },
  { id: 'estatisticas', label: 'Estatísticas', icon: 'query_stats' }
]
const tab = ref('faturamento')

// Demonstração: 25 segundos e volta para o Dashboard Fiscal, com o contato
// da Software House para liberar o acesso.
const DEMO_SEGUNDOS = 25
const router = useRouter()
const $q = useQuasar()
const restante = ref(DEMO_SEGUNDOS)
// Até saber se está liberado, conta como demonstração.
const demo = ref(true)
const loginOpen = ref(false)
let demoTimer = null
function pararDemo () {
  if (demoTimer) clearInterval(demoTimer)
  demoTimer = null
}
// "Liberar": o tempo para enquanto o suporte digita o login.
function liberarAbrir () {
  pararDemo()
  loginOpen.value = true
}
async function liberar () {
  const res = await window.api.settings.setDashboardAccess(true)
  if (res?.ok) {
    demo.value = false
    $q.notify({ type: 'positive', message: 'Dashboard Gerencial liberado para esta empresa.' })
  } else {
    $q.notify({ type: 'negative', message: res?.message ?? 'Não foi possível liberar.' })
    iniciarDemo()
  }
}
function avisoAcesso () {
  const sh = settingsStore.softwareHouse ?? {}
  const nome = sh.name?.trim() || 'a Software House'
  // Telefone sem quebrar de linha (espaço e hífen inseparáveis).
  const fone = formatPhone(sh.whatsapp).replace(/ /g, '\u00a0').replace(/-/g, '\u2011')
  $q.dialog({
    title: 'Dashboard Gerencial',
    message: `Para ter acesso à Dashboard Gerencial, entre em contato com ${nome}` + (fone ? ` pelo WhatsApp ${fone}.` : '.'),
    ok: fone ? { label: 'Chamar no WhatsApp', color: 'positive', unelevated: true, noCaps: true } : { label: 'OK', color: 'primary', flat: true },
    cancel: fone ? { label: 'Fechar', flat: true, noCaps: true } : false,
    persistent: true
  }).onOk(() => {
    if (fone) window.api.settings.openSupportWhatsapp()
  })
}
function iniciarDemo () {
  pararDemo()
  demoTimer = setInterval(() => {
    // Login do suporte aberto: espera (fechar sem liberar volta a contar).
    if (loginOpen.value) return
    restante.value--
    if (restante.value <= 0) {
      pararDemo()
      router.push('/')
      avisoAcesso()
    }
  }, 1000)
}
onMounted(async () => {
  demo.value = !(await window.api.settings.getDashboardAccess())
  if (demo.value) iniciarDemo()
})
onBeforeUnmount(pararDemo)

// Paleta categórica validada para fundo escuro (ordem fixa) + cores de status.
const C = {
  blue: '#338ced', orange: '#e76624', aqua: '#00a888', yellow: '#d28e05', magenta: '#e24d8b',
  green: '#0aac23', violet: '#9887ef', red: '#eb6263',
  good: '#0aac23', warn: '#fbb315', crit: '#dc3c3d'
}
const SERIES = [C.blue, C.orange, C.aqua, C.yellow, C.magenta, C.green, C.violet, C.red]
const TXT = '#e8eef8'
const TXT2 = '#93a4be'
const GRID = '#1f2c47'

function pageHeight (offset) {
  return { height: offset ? `calc(100vh - ${offset}px)` : '100vh' }
}
const thumbStyle = { right: '2px', borderRadius: '4px', backgroundColor: '#338ced', width: '6px', opacity: '0.6' }
const barStyle = { right: '0', borderRadius: '6px', backgroundColor: '#1f2c47', width: '10px', opacity: '0.5' }

const empresa = computed(() => settingsStore.company?.name || settingsStore.company?.razaoSocial || 'Empresa')
const periodLabel = computed(() => {
  const p = queryStore.consultedPeriod
  if (!p) return ''
  const br = (iso) => iso.split('-').reverse().join('/')
  return p.dataInicial === p.dataFinal ? br(p.dataInicial) : `${br(p.dataInicial)} a ${br(p.dataFinal)}`
})

// ---------- formatação ----------
const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const money = (v) => brl.format(Number(v) || 0)
const int = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(Number(v) || 0)
const dec = (v) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(Number(v) || 0)
const pct = (f, casas = 1) => `${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: casas, minimumFractionDigits: casas ? 0 : 0 }).format((Number(f) || 0) * 100)}%`
const shortMoney = (v) => {
  if (Math.abs(v) >= 1_000_000) return `R$ ${dec(v / 1_000_000)} mi`
  if (Math.abs(v) >= 1000) return `R$ ${dec(v / 1000)} mil`
  return `R$ ${int(v)}`
}
const fracFat = (v) => (k.value.faturamento ? (Number(v) || 0) / k.value.faturamento : 0)

// ---------- pequenos componentes da tela ----------
const CardTitle = defineComponent({
  props: { titulo: String, sub: String },
  setup: (p) => () => h('div', { class: 'card-title' }, [
    h('h2', p.titulo),
    p.sub ? h('div', { class: 'card-sub' }, p.sub) : null
  ])
})

const KpiTile = defineComponent({
  props: { label: String, value: String, sub: String, color: String, spark: Array },
  setup: (p) => () => h('section', { class: 'dash-card kpi' }, [
    h('div', { class: 'kpi-label' }, [h('span', { class: 'kpi-dot', style: { background: p.color } }), p.label]),
    h('div', { class: 'kpi-value' }, p.value),
    h('div', { class: 'kpi-sub' }, p.sub),
    p.spark?.length > 1
      ? h(EChart, {
          height: 44,
          option: {
            animationDuration: 900,
            grid: { left: 0, right: 0, top: 4, bottom: 2 },
            xAxis: { type: 'category', show: false, data: p.spark.map((_, i) => i) },
            yAxis: { type: 'value', show: false, scale: true },
            series: [{ type: 'line', data: p.spark, symbol: 'none', smooth: 0.3, lineStyle: { color: p.color, width: 2 }, areaStyle: { color: p.color, opacity: 0.12 } }]
          }
        })
      : null
  ])
})

// Barras horizontais em HTML (rótulo, valor e detalhe à direita).
const HBars = defineComponent({
  props: { items: Array },
  setup: (p) => () => {
    const lista = p.items ?? []
    if (!lista.length) return h('div', { class: 'dash-muted' }, 'Sem dados no período.')
    const max = Math.max(...lista.map((i) => i.value), 0) || 1
    return h('div', { class: 'hbars' }, lista.map((i) => h('div', { class: 'hbar' }, [
      h('div', { class: 'hbar-top' }, [
        h('span', { class: 'hbar-label', title: i.label }, i.label),
        h('span', { class: 'hbar-valor' }, [i.texto, i.extra ? h('span', { class: 'hbar-extra' }, ` · ${i.extra}`) : null])
      ]),
      h('div', { class: 'hbar-trilho' }, [
        h('div', { class: 'hbar-barra', style: { width: `${Math.max((i.value / max) * 100, i.value ? 1.5 : 0)}%`, background: i.cor, boxShadow: `0 0 10px ${i.cor}66` } })
      ])
    ])))
  }
})

// ---------- números derivados ----------
const vendasDia = computed(() => (k.value.diasComVenda ? k.value.vendas / k.value.diasComVenda : 0))
const recordeVendas = computed(() => Math.max(0, ...d.value.porDia.map((p) => p.count)))
const melhorSemana = computed(() => d.value.semana.reduce((b, s) => (s.value > (b?.value ?? 0) ? s : b), null))
const recebido = computed(() => d.value.pagamento.reduce((s, p) => s + p.value, 0))
const dinheiro = computed(() => d.value.pagamento.filter((p) => /dinheiro/i.test(p.label)).reduce((s, p) => s + p.value, 0))
const fiado = computed(() => d.value.pagamento.filter((p) => /cr[eé]dito loja|outros|futuro|sem pagamento/i.test(p.label)).reduce((s, p) => s + p.value, 0))
const docsSub = computed(() => {
  const partes = []
  if (k.value.nfce) partes.push(`${int(k.value.nfce)} NFC-e`)
  if (k.value.nfe) partes.push(`${int(k.value.nfe)} NF-e`)
  if (k.value.inutilizadas) partes.push(`${int(k.value.inutilizadas)} inutilizações`)
  return partes.join(' + ') || 'nenhum documento'
})

const cor = (i) => SERIES[i % SERIES.length]
const pagamentoBars = computed(() => topN(d.value.pagamento, 7).map((p, i) => ({
  label: p.label, value: p.value, texto: money(p.value), extra: `${pct(fracFat(p.value))} · ${int(p.count)} pgtos`, cor: cor(i)
})))
const situacaoBars = computed(() => [
  { label: 'Autorizadas', value: k.value.autorizadas, cor: C.good },
  { label: 'Emitidas em contingência', value: k.value.contingencia, cor: C.warn },
  { label: 'Inutilizações', value: k.value.inutilizadas, cor: C.violet },
  { label: 'Canceladas', value: k.value.canceladas, cor: C.crit },
  { label: 'Pendentes, rejeitadas ou denegadas', value: k.value.pendentes + k.value.rejeitadas + k.value.denegadas, cor: '#8a97ad' }
].map((i) => ({ ...i, texto: int(i.value) })))
const tributoBars = computed(() => [
  { label: 'Tributos aproximados (Lei 12.741)', value: k.value.tributos },
  ...d.value.impostos
].map((i, idx) => ({ label: i.label, value: i.value, texto: money(i.value), extra: pct(fracFat(i.value)), cor: cor(idx + 1) })))
const totalCfop = computed(() => d.value.cfop.reduce((s, c) => s + c.value, 0) || 1)
const cfopBars = computed(() => topN(d.value.cfop, 8).map((c, i) => ({ label: c.label, value: c.value, texto: money(c.value), extra: pct(c.value / totalCfop.value), cor: cor(i) })))
const fmtNcm = (n) => (/^\d{8}$/.test(n) ? `${n.slice(0, 4)}.${n.slice(4, 6)}.${n.slice(6)}` : n)
const ncmBars = computed(() => d.value.ncm.slice(0, 8).map((c) => ({ label: fmtNcm(c.label), value: c.value, texto: money(c.value), cor: C.blue })))
const titulo = (s) => String(s).toLowerCase().replace(/(^|\s)\S/g, (m) => m.toUpperCase())
const produtoBars = computed(() => d.value.produto.slice(0, 10).map((p) => ({ label: titulo(p.label), value: p.value, texto: money(p.value), extra: `${dec(p.count)} un`, cor: C.blue })))
const produtoQtdBars = computed(() => d.value.produtoQtd.slice(0, 10).map((p) => ({ label: titulo(p.label), value: p.count, texto: `${dec(p.count)} un`, extra: money(p.value), cor: C.aqua })))
const caixaBars = computed(() => topN(d.value.caixa, 7).map((c, i) => ({ label: c.label, value: c.value, texto: money(c.value), extra: `${int(c.count)} vendas`, cor: cor(i) })))

// ---------- gráficos (ECharts) ----------
const tooltip = {
  backgroundColor: '#0f1a2e',
  borderColor: '#2b3b5c',
  textStyle: { color: TXT, fontSize: 12 },
  extraCssText: 'box-shadow: 0 4px 16px rgba(0,0,0,.5); border-radius: 8px;'
}
const eixoValor = (formatter) => ({
  type: 'value',
  splitNumber: 4,
  splitLine: { lineStyle: { color: GRID } },
  axisLabel: { color: TXT2, fontSize: 11, formatter }
})
const eixoCategoria = (data) => ({
  type: 'category',
  data,
  axisLine: { lineStyle: { color: GRID } },
  axisTick: { show: false },
  axisLabel: { color: TXT2, fontSize: 11 }
})
const grid = { left: 8, right: 12, top: 16, bottom: 4, containLabel: true }

const diarioOption = computed(() => {
  const dias = d.value.porDia
  return {
    grid: { ...grid, top: 28 },
    tooltip: { ...tooltip, trigger: 'axis', formatter: (ps) => { const p = dias[ps[0].dataIndex]; return `${p.title}<br><b>${money(p.value)}</b> · ${p.count} venda(s)` } },
    xAxis: { ...eixoCategoria(dias.map((p) => p.label)), boundaryGap: false },
    yAxis: eixoValor(shortMoney),
    series: [{
      type: 'line',
      data: dias.map((p) => p.value),
      symbol: 'circle',
      symbolSize: 7,
      itemStyle: { color: '#0b1220', borderColor: C.blue, borderWidth: 2 },
      lineStyle: { color: C.blue, width: 2.5, shadowColor: C.blue, shadowBlur: 8 },
      areaStyle: {
        color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: 'rgba(51,140,237,.35)' }, { offset: 1, color: 'rgba(51,140,237,0)' }] }
      },
      markLine: {
        silent: true,
        symbol: 'none',
        lineStyle: { color: C.yellow, type: 'dashed' },
        label: { color: C.yellow, formatter: () => `média ${money(k.value.mediaDiaria)}`, position: 'insideEndTop' },
        data: [{ yAxis: k.value.mediaDiaria }]
      }
    }]
  }
})

function barras (itens, { destaque = -1, color = C.blue, fmt = shortMoney, tip = (i) => money(i.value) } = {}) {
  return {
    grid,
    tooltip: { ...tooltip, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(51,140,237,.08)' } }, formatter: (ps) => { const i = itens[ps[0].dataIndex]; return `${i.title ?? i.label}<br><b>${tip(i)}</b>` } },
    xAxis: eixoCategoria(itens.map((i) => i.label)),
    yAxis: eixoValor(fmt),
    series: [{
      type: 'bar',
      barMaxWidth: 34,
      data: itens.map((i, idx) => ({
        value: i.value,
        itemStyle: { color: idx === destaque ? C.orange : color, borderRadius: [4, 4, 0, 0] }
      }))
    }]
  }
}
const horaOption = computed(() => {
  const itens = d.value.porHora
  const pico = itens.findIndex((i) => i.label === k.value.horaPico?.label)
  return barras(itens, { destaque: pico, tip: (i) => `${money(i.value)} · ${i.count} venda(s)` })
})
const semanaOption = computed(() => {
  const itens = d.value.semana
  return barras(itens, { destaque: itens.indexOf(melhorSemana.value), color: C.aqua, tip: (i) => `${money(i.value)} · ${i.count} venda(s)` })
})
const ticketFormaOption = computed(() => {
  const itens = topN(d.value.pagamento, 6).map((p) => ({ label: p.label.replace('Cartão de ', 'Cartão '), value: p.count ? p.value / p.count : 0, count: p.count }))
  const o = barras(itens, { fmt: (v) => `R$ ${int(v)}`, tip: (i) => `ticket médio ${money(i.value)} · ${i.count} pgtos` })
  o.series[0].data.forEach((dt, idx) => { dt.itemStyle.color = cor(idx) })
  return o
})
const recebimentosDiaOption = computed(() => {
  const { formas, dias } = d.value.pagamentoPorDia
  const labels = d.value.porDia.map((p) => p.label)
  return {
    grid: { ...grid, top: 36 },
    legend: { top: 0, textStyle: { color: TXT2 }, icon: 'roundRect', itemWidth: 12, itemHeight: 8 },
    tooltip: { ...tooltip, trigger: 'axis', axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(51,140,237,.08)' } }, valueFormatter: money },
    xAxis: eixoCategoria(labels),
    yAxis: eixoValor(shortMoney),
    series: formas.map((f, fi) => ({
      name: f,
      type: 'bar',
      stack: 'pag',
      barMaxWidth: 26,
      itemStyle: { color: cor(fi), borderColor: '#111c30', borderWidth: 1 },
      data: dias.map((linha) => Math.round(linha[fi] * 100) / 100)
    }))
  }
})
const faixaOption = computed(() => {
  const itens = d.value.faixas
  const maior = itens.reduce((b, i, idx) => (i.count > (itens[b]?.count ?? -1) ? idx : b), -1)
  return barras(itens.map((i) => ({ ...i, value: i.count, valor: i.value })), { destaque: maior, color: C.violet, fmt: (v) => int(v), tip: (i) => `${int(i.value)} venda(s) · ${money(i.valor)}` })
})

// Mapa de calor: só as horas que tiveram venda (de ponta a ponta).
const horasCalor = computed(() => {
  const usadas = []
  d.value.calor.forEach((linha) => linha.forEach((v, hh) => { if (v) usadas.push(hh) }))
  if (!usadas.length) return []
  const out = []
  for (let hh = Math.min(...usadas); hh <= Math.max(...usadas); hh++) out.push(hh)
  return out
})
const maxCalor = computed(() => Math.max(1, ...d.value.calor.flat()))
const RAMPA = ['#14223a', '#0f4a96', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7']
function corCalor (v) {
  if (!v) return { background: RAMPA[0], color: TXT2 }
  const f = v / maxCalor.value
  return { background: RAMPA[Math.min(6, 1 + Math.floor(f * 5.99))], color: f > 0.55 ? '#0b1220' : TXT }
}
</script>

<style scoped>
.dash {
  background: #0b1220;
  color: #e8eef8;
}
.dash-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
  padding: 14px 24px;
  border-bottom: 1px solid #1f2c47;
  background: linear-gradient(180deg, #0f1a2e, #0b1220);
}
.dash-title { flex: 1 1 240px; }
.dash-kicker {
  font-size: 11px;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: #00a888;
  font-weight: 600;
}
.dash-h1 {
  margin: 0;
  font-family: 'Space Grotesk', 'Segoe UI', sans-serif;
  font-size: 24px;
  line-height: 1.2;
  font-weight: 600;
  color: #e8eef8;
}
.dash-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dash-tab {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 18px;
  border-radius: 999px;
  border: 1px solid #1f2c47;
  background: transparent;
  color: #93a4be;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all .15s;
}
.dash-tab:hover { color: #e8eef8; border-color: #338ced; }
.dash-tab.ativo {
  background: #338ced;
  border-color: #338ced;
  color: #fff;
  box-shadow: 0 0 18px rgba(51, 140, 237, .45);
}
.dash-empresa {
  flex: 1 1 240px;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
}
.dash-empresa-nome { font-size: 13px; font-weight: 600; white-space: nowrap; }
.dash-demo {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid #fbb315;
  color: #fbb315;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.dash-empresa-sub { font-size: 12px; color: #93a4be; }
.dash-led {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #0aac23;
  box-shadow: 0 0 10px #0aac23;
}
.dash-main {
  max-width: 1400px;
  margin: 0 auto;
  padding: 20px 24px 32px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.grade { display: grid; gap: 16px; }
.g2 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.g3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.g4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.g5 { grid-template-columns: repeat(5, minmax(0, 1fr)); }
@media (max-width: 1100px) {
  .g4, .g5 { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .g3 { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (max-width: 800px) {
  .g2, .g3 { grid-template-columns: minmax(0, 1fr); }
}
.dash-muted { color: #93a4be; font-size: 12px; }
.dash-rodape { color: #93a4be; font-size: 12px; }
.composicao .num {
  font-family: 'Space Grotesk', 'Segoe UI', sans-serif;
  font-size: 22px;
  font-weight: 600;
  margin-top: 4px;
}
.calor { display: grid; gap: 4px; }
.calor-h { font-size: 10px; color: #93a4be; text-align: center; }
.calor-d { font-size: 12px; color: #93a4be; display: flex; align-items: center; }
.calor-c {
  height: 30px;
  border-radius: 5px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
}
</style>

<style>
/* Peças compartilhadas pelos componentes do dashboard (sem escopo). */
.dash .dash-card {
  background: #111c30;
  border: 1px solid #1f2c47;
  border-radius: 14px;
  padding: 16px 18px;
  min-width: 0;
}
.dash .card-title { margin-bottom: 12px; }
.dash .card-title h2 {
  margin: 0;
  font-size: 15px;
  line-height: 1.3;
  font-weight: 600;
  color: #e8eef8;
}
.dash .card-sub { font-size: 12px; color: #93a4be; margin-top: 2px; }
.dash .kpi-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: #93a4be;
  text-transform: uppercase;
  letter-spacing: .08em;
}
.dash .kpi-dot { width: 8px; height: 8px; border-radius: 2px; }
.dash .kpi-value {
  font-family: 'Space Grotesk', 'Segoe UI', sans-serif;
  font-size: 28px;
  font-weight: 600;
  color: #e8eef8;
  margin-top: 8px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.dash .kpi-sub { font-size: 12px; color: #93a4be; margin-top: 2px; }
.dash .hbars { display: flex; flex-direction: column; gap: 14px; }
.dash .hbar { display: flex; flex-direction: column; gap: 6px; }
.dash .hbar-top { display: flex; justify-content: space-between; gap: 12px; font-size: 13px; }
.dash .hbar-label { color: #e8eef8; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dash .hbar-valor { color: #e8eef8; font-weight: 600; white-space: nowrap; }
.dash .hbar-extra { color: #93a4be; font-weight: 400; }
.dash .hbar-trilho { height: 10px; background: #1a2740; border-radius: 6px; }
.dash .hbar-barra { height: 10px; border-radius: 6px; transition: width .6s ease; }
</style>
