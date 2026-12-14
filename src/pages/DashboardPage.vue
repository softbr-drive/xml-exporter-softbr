<template>
  <!-- A página ocupa exatamente a área abaixo do cabeçalho; o conteúdo rola
       dentro dela, sem mudar o tamanho da janela. -->
  <q-page :style-fn="pageHeight" class="column no-wrap dashboard">
    <div class="row items-center q-px-md q-pt-md q-pb-sm">
      <q-btn flat dense round icon="arrow_back" to="/" aria-label="Voltar" />
      <div class="text-h6 q-ml-sm">Dashboard Gerencial</div>
      <q-chip v-if="periodLabel" dense outline color="primary" class="q-ml-sm">{{ periodLabel }}</q-chip>
      <q-space />
      <q-btn flat no-caps icon="search" label="Consultar outro período" to="/" />
    </div>

    <q-scroll-area class="col" :thumb-style="thumbStyle" :bar-style="barStyle">
      <div class="q-px-md q-pb-md">
        <!-- Sem consulta: o dashboard usa as notas consultadas na tela de notas. -->
        <q-card v-if="!rows.length" flat bordered class="q-pa-lg text-center">
          <q-icon name="insights" size="48px" color="grey-5" />
          <div class="text-subtitle1 q-mt-sm">Nenhuma nota consultada ainda.</div>
          <div class="text-grey-7">Escolha o período na tela de notas e clique em <b>Consultar</b>; o dashboard mostra o resultado.</div>
          <q-btn class="q-mt-md" color="primary" unelevated no-caps label="Ir para a tela de notas" to="/" />
        </q-card>

        <template v-else>
          <!-- Indicadores -->
          <div class="kpis q-mb-md">
            <q-card v-for="k in kpis" :key="k.label" flat bordered class="kpi">
              <div class="kpi-label"><q-icon :name="k.icon" size="18px" class="q-mr-xs" />{{ k.label }}</div>
              <div class="kpi-value">{{ k.value }}</div>
              <div v-if="k.hint" class="kpi-hint">{{ k.hint }}</div>
            </q-card>
          </div>

          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-lg-8">
              <q-card flat bordered class="full-height">
                <div class="card-title">Faturamento diário</div>
                <e-chart :option="dayOption" :height="280" />
              </q-card>
            </div>
            <div class="col-12 col-lg-4">
              <q-card flat bordered class="full-height">
                <div class="card-title">Formas de pagamento</div>
                <e-chart :option="paymentOption" :height="280" />
              </q-card>
            </div>
          </div>

          <q-card flat bordered class="q-mb-md">
            <div class="card-title">Formas de pagamento — detalhe</div>
            <div class="q-px-md q-pb-md">
              <div class="list-head"><span>Forma</span><span>R$</span><span>%</span><span>Qtd.</span></div>
              <bar-list :items="paymentItems" show-count count-label="pagamento(s)" />
            </div>
          </q-card>

          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">Ticket médio diário</div>
                <e-chart :option="ticketOption" :height="240" />
              </q-card>
            </div>
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">Vendas diárias</div>
                <e-chart :option="salesCountOption" :height="240" />
              </q-card>
            </div>
          </div>

          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">Faturamento horário</div>
                <e-chart :option="hourOption" :height="240" />
              </q-card>
            </div>
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">Dia da semana</div>
                <e-chart :option="weekOption" :height="240" />
              </q-card>
            </div>
          </div>

          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-lg-4">
              <q-card flat bordered class="full-height">
                <div class="card-title">Caixas</div>
                <e-chart :option="cashierOption" :height="260" />
              </q-card>
            </div>
            <div class="col-12 col-lg-8">
              <q-card flat bordered class="full-height">
                <div class="card-title">CFOP</div>
                <e-chart :option="cfopOption" :height="hbarHeight(cfopItems)" />
              </q-card>
            </div>
          </div>

          <div class="row q-col-gutter-md q-mb-md">
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">NCM — 10 maiores</div>
                <e-chart :option="ncmOption" :height="hbarHeight(ncmItems)" />
              </q-card>
            </div>
            <div class="col-12 col-lg-6">
              <q-card flat bordered class="full-height">
                <div class="card-title">Produtos mais vendidos — 10 maiores</div>
                <e-chart :option="productOption" :height="hbarHeight(productItems)" />
              </q-card>
            </div>
          </div>

          <div class="text-caption text-grey-7">
            Considera as notas autorizadas da consulta atual ({{ data.kpi.vendas }} venda(s)); canceladas e inutilizadas
            ficam de fora. Valores por item já descontam o desconto do item; pagamentos já descontam o troco.
            <template v-if="data.kpi.semXml"> {{ data.kpi.semXml }} nota(s) sem XML legível não entraram.</template>
          </div>
        </template>
      </div>
    </q-scroll-area>
  </q-page>
</template>

<script setup>
import { computed } from 'vue'
import { useQueryStore } from '@/stores/query-store'
import { buildDashboard, topN } from '@/utils/dashboard'
import EChart from '@/components/dashboard/EChart.vue'
import BarList from '@/components/dashboard/BarList.vue'

const queryStore = useQueryStore()
const rows = computed(() => queryStore.rows ?? [])
const data = computed(() => buildDashboard(rows.value))

function pageHeight (offset) {
  return { height: offset ? `calc(100vh - ${offset}px)` : '100vh' }
}
const thumbStyle = { right: '2px', borderRadius: '4px', backgroundColor: '#257de0', width: '6px', opacity: '0.5' }
const barStyle = { right: '0', borderRadius: '6px', backgroundColor: '#e6e8eb', width: '10px', opacity: '0.4' }

const periodLabel = computed(() => {
  const p = queryStore.consultedPeriod
  if (!p) return ''
  const br = (iso) => iso.split('-').reverse().join('/')
  return `${br(p.dataInicial)} a ${br(p.dataFinal)}`
})

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const qty = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 })
const money = (v) => brl.format(v ?? 0)
const pct = (v, total) => (total ? `${((v / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%')
const shortMoney = (v) => {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (Math.abs(v) >= 1000) return `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return `R$ ${int.format(v)}`
}

const kpis = computed(() => {
  const k = data.value.kpi
  return [
    { label: 'Faturamento', icon: 'payments', value: money(k.faturamento), hint: `Mercadoria ${money(k.mercadoria)}` },
    { label: 'Serviço', icon: 'room_service', value: money(k.servico), hint: k.faturamento ? `${((k.servico / k.faturamento) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% do faturamento` : '' },
    { label: 'Vendas', icon: 'receipt_long', value: int.format(k.vendas) },
    { label: 'Ticket médio', icon: 'sell', value: money(k.ticketMedio) },
    { label: 'Itens vendidos', icon: 'restaurant', value: int.format(k.itens) },
    { label: 'Descontos', icon: 'percent', value: money(k.descontos) },
    { label: 'Tributos aprox.', icon: 'account_balance', value: money(k.tributos), hint: 'Lei 12.741' },
    { label: 'Canceladas', icon: 'block', value: int.format(k.canceladas), hint: money(k.valorCanceladas) }
  ]
})

// Paleta categórica validada (ordem fixa, nunca reciclada): azul, laranja,
// água, amarelo, magenta, verde, violeta, vermelho. 9+ categorias viram "Outros".
const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const SERIES_1 = '#257de0'
const SERIES_1_HOVER = '#1b64be'
const TEXT = '#191919'
const TEXT_2 = '#666666'
const GRID = '#e6e8eb'

const paymentItems = computed(() => topN(data.value.pagamento, 7))
const cashierItems = computed(() => topN(data.value.caixa, 7))
const cfopItems = computed(() => topN(data.value.cfop, 10))
const ncmItems = computed(() => topN(data.value.ncm, 10))
const productItems = computed(() => topN(data.value.produto, 10))

const tooltip = {
  backgroundColor: '#ffffff',
  borderColor: '#e0e0e0',
  textStyle: { color: TEXT, fontSize: 12 },
  extraCssText: 'box-shadow: 0 2px 8px rgba(0,0,0,.12); border-radius: 6px;'
}
const valueAxis = (formatter) => ({
  type: 'value',
  splitNumber: 4,
  splitLine: { lineStyle: { color: GRID } },
  axisLabel: { color: TEXT_2, formatter }
})
const categoryAxis = (labels) => ({
  type: 'category',
  data: labels,
  axisTick: { show: false },
  axisLine: { lineStyle: { color: GRID } },
  axisLabel: { color: TEXT_2 }
})
const barSeries = (values) => ({
  type: 'bar',
  data: values,
  barMaxWidth: 28,
  itemStyle: { color: SERIES_1, borderRadius: [4, 4, 0, 0] },
  emphasis: { itemStyle: { color: SERIES_1_HOVER } }
})

// Colunas de faturamento (dia, hora, dia da semana).
function columnOption (points) {
  return {
    animationDuration: 500,
    grid: { left: 64, right: 16, top: 16, bottom: 28 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(37,125,224,0.08)' } },
      formatter: (params) => {
        const p = points[params[0].dataIndex]
        return `<b>${p.title ?? p.label}</b><br>${money(p.value)}<br><span style="color:${TEXT_2}">${int.format(p.count)} venda(s)</span>`
      }
    },
    xAxis: categoryAxis(points.map((p) => p.label)),
    yAxis: valueAxis(shortMoney),
    series: [barSeries(points.map((p) => p.value))]
  }
}

const dayOption = computed(() => columnOption(data.value.porDia))
const hourOption = computed(() => columnOption(data.value.porHora))
const weekOption = computed(() => columnOption(data.value.semana))

// Linha: ticket médio de cada dia (2px, marcadores visíveis).
const ticketOption = computed(() => {
  const points = data.value.porDia.map((p) => ({ ...p, ticket: p.count ? p.value / p.count : null }))
  return {
    animationDuration: 500,
    grid: { left: 64, right: 16, top: 16, bottom: 28 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'line', lineStyle: { color: TEXT_2, type: 'dashed' } },
      formatter: (params) => {
        const p = points[params[0].dataIndex]
        return `<b>${p.title}</b><br>Ticket médio ${p.ticket === null ? '—' : money(p.ticket)}<br>` +
          `<span style="color:${TEXT_2}">${int.format(p.count)} venda(s)</span>`
      }
    },
    xAxis: { ...categoryAxis(points.map((p) => p.label)), boundaryGap: false },
    yAxis: { ...valueAxis((v) => `R$ ${int.format(v)}`), scale: true },
    series: [{
      type: 'line',
      data: points.map((p) => (p.ticket === null ? null : Number(p.ticket.toFixed(2)))),
      smooth: 0.25,
      connectNulls: false,
      symbol: 'circle',
      symbolSize: 8,
      lineStyle: { width: 2, color: SERIES_1 },
      itemStyle: { color: SERIES_1, borderColor: '#ffffff', borderWidth: 2 },
      areaStyle: { color: 'rgba(37,125,224,0.08)' }
    }]
  }
})

// Quantidade de vendas por dia (medida diferente do R$: gráfico próprio).
const salesCountOption = computed(() => {
  const points = data.value.porDia
  return {
    animationDuration: 500,
    grid: { left: 48, right: 16, top: 16, bottom: 28 },
    tooltip: {
      ...tooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(37,125,224,0.08)' } },
      formatter: (params) => {
        const p = points[params[0].dataIndex]
        return `<b>${p.title}</b><br>${int.format(p.count)} venda(s)<br><span style="color:${TEXT_2}">${money(p.value)}</span>`
      }
    },
    xAxis: categoryAxis(points.map((p) => p.label)),
    yAxis: valueAxis((v) => int.format(v)),
    series: [barSeries(points.map((p) => p.count))]
  }
})

// Rosca com o total no centro e legenda; % e R$ no tooltip.
function donutOption (items, countLabel) {
  const total = items.reduce((s, i) => s + i.value, 0)
  return {
    animationDuration: 500,
    color: CATEGORICAL,
    tooltip: {
      ...tooltip,
      trigger: 'item',
      formatter: (p) => `<b>${p.name}</b><br>${money(p.value)} · ${pct(p.value, total)}<br>` +
        `<span style="color:${TEXT_2}">${int.format(items[p.dataIndex].count)} ${countLabel}</span>`
    },
    legend: {
      bottom: 0,
      type: 'scroll',
      icon: 'circle',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: TEXT },
      formatter: (name) => {
        const item = items.find((i) => i.label === name)
        return `${name}  ${pct(item?.value ?? 0, total)}`
      }
    },
    series: [{
      type: 'pie',
      radius: ['48%', '72%'],
      center: ['50%', '44%'],
      itemStyle: { borderColor: '#ffffff', borderWidth: 2, borderRadius: 4 },
      label: {
        show: true,
        position: 'center',
        formatter: () => `{v|${shortMoney(total)}}\n{l|total}`,
        rich: { v: { fontSize: 16, fontWeight: 600, color: TEXT, lineHeight: 22 }, l: { fontSize: 11, color: TEXT_2 } }
      },
      emphasis: { scale: true, scaleSize: 4 },
      data: items.map((i) => ({ name: i.label, value: Number(i.value.toFixed(2)) }))
    }]
  }
}

const paymentOption = computed(() => donutOption(paymentItems.value, 'pagamento(s)'))
const cashierOption = computed(() => donutOption(cashierItems.value, 'venda(s)'))

// Barras horizontais em ranking (maior em cima), com R$ e % na ponta.
function hbarHeight (items) {
  return Math.max(160, items.length * 30 + 40)
}
function hbarOption (items, countLabel) {
  const total = items.reduce((s, i) => s + i.value, 0)
  const ordered = [...items].reverse()
  return {
    animationDuration: 500,
    grid: { left: 8, right: 150, top: 8, bottom: 8, containLabel: true },
    tooltip: {
      ...tooltip,
      trigger: 'item',
      formatter: (p) => {
        const item = ordered[p.dataIndex]
        return `<b>${item.label}</b><br>${money(item.value)} · ${pct(item.value, total)}<br>` +
          `<span style="color:${TEXT_2}">${qty.format(item.count)} ${countLabel}</span>`
      }
    },
    xAxis: { type: 'value', show: false },
    yAxis: {
      type: 'category',
      data: ordered.map((i) => i.label),
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: TEXT, width: 180, overflow: 'truncate' }
    },
    series: [{
      type: 'bar',
      data: ordered.map((i) => Number(i.value.toFixed(2))),
      barMaxWidth: 16,
      itemStyle: { color: SERIES_1, borderRadius: [0, 4, 4, 0] },
      emphasis: { itemStyle: { color: SERIES_1_HOVER } },
      label: {
        show: true,
        position: 'right',
        color: TEXT,
        formatter: (p) => `${money(p.value)}  {s|${pct(p.value, total)}}`,
        rich: { s: { color: TEXT_2 } }
      }
    }]
  }
}

const cfopOption = computed(() => hbarOption(cfopItems.value, 'unidade(s)'))
const ncmOption = computed(() => hbarOption(ncmItems.value, 'unidade(s)'))
const productOption = computed(() => hbarOption(productItems.value, 'unidade(s)'))
</script>

<style scoped>
.kpis {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
  gap: 12px;
}
.kpi {
  padding: 12px 14px;
  border-radius: 8px;
}
.kpi-label {
  color: #666666;
  font-size: 13px;
  display: flex;
  align-items: center;
}
.kpi-value {
  font-size: 22px;
  font-weight: 600;
  color: #191919;
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}
.kpi-hint {
  font-size: 12px;
  color: #666666;
}
.card-title {
  font-size: 15px;
  font-weight: 600;
  color: #191919;
  padding: 14px 16px 4px;
}
.list-head {
  display: grid;
  grid-template-columns: minmax(110px, 30%) 1fr 96px 48px 48px;
  column-gap: 10px;
  padding: 0 4px 4px;
  font-size: 11px;
  color: #666666;
  text-transform: uppercase;
  letter-spacing: 0.02em;
}
.list-head span:nth-child(2) {
  grid-column: 3;
  text-align: right;
}
.list-head span:nth-child(3),
.list-head span:nth-child(4) {
  text-align: right;
}
</style>
