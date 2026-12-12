<template>
  <q-page class="q-pa-md dashboard">
    <div class="row items-center q-mb-md">
      <q-btn flat dense round icon="arrow_back" to="/" aria-label="Voltar" />
      <div class="text-h6 q-ml-sm">Dashboard de vendas</div>
      <q-chip v-if="periodLabel" dense outline color="primary" class="q-ml-sm">{{ periodLabel }}</q-chip>
      <q-space />
      <q-btn flat no-caps icon="search" label="Consultar outro período" to="/" />
    </div>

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

      <q-card flat bordered class="q-mb-md">
        <q-card-section class="q-pb-none"><div class="card-title">Faturamento por dia</div></q-card-section>
        <e-chart :option="dayOption" :height="260" />
      </q-card>

      <div class="row q-col-gutter-md q-mb-md">
        <div class="col-12 col-lg-6">
          <q-card flat bordered class="full-height">
            <q-card-section class="q-pb-none"><div class="card-title">Formas de pagamento</div></q-card-section>
            <e-chart :option="paymentOption" :height="240" />
            <q-card-section class="q-pt-none">
              <div class="list-head"><span>Forma</span><span>R$</span><span>%</span><span>Qtd.</span></div>
              <bar-list :items="paymentItems" show-count count-label="pagamento(s)" />
            </q-card-section>
          </q-card>
        </div>
        <div class="col-12 col-lg-6">
          <q-card flat bordered class="full-height">
            <q-card-section class="q-pb-none"><div class="card-title">Faturamento por hora do dia</div></q-card-section>
            <e-chart :option="hourOption" :height="240" />
            <q-card-section class="q-pt-none">
              <div class="card-subtitle q-mb-xs">Por caixa / conexão</div>
              <div class="list-head"><span>Caixa</span><span>R$</span><span>%</span><span /></div>
              <bar-list :items="data.caixa" />
            </q-card-section>
          </q-card>
        </div>
      </div>

      <div class="row q-col-gutter-md q-mb-md">
        <div class="col-12 col-lg-6">
          <q-card flat bordered class="full-height">
            <q-card-section>
              <div class="card-title q-mb-sm">Por CFOP</div>
              <div class="list-head"><span>CFOP</span><span>R$</span><span>%</span><span>Qtd.</span></div>
              <bar-list :items="topN(data.cfop, 12)" :total="data.kpi.faturamentoItens" show-count count-label="unidade(s)" />
            </q-card-section>
          </q-card>
        </div>
        <div class="col-12 col-lg-6">
          <q-card flat bordered class="full-height">
            <q-card-section>
              <div class="card-title q-mb-sm">Por NCM (10 maiores)</div>
              <div class="list-head"><span>NCM</span><span>R$</span><span>%</span><span>Qtd.</span></div>
              <bar-list :items="topN(data.ncm, 10)" show-count count-label="unidade(s)" />
            </q-card-section>
          </q-card>
        </div>
      </div>

      <q-card flat bordered class="q-mb-md">
        <q-card-section>
          <div class="card-title q-mb-sm">Produtos mais vendidos (15 maiores em R$)</div>
          <div class="list-head"><span>Produto</span><span>R$</span><span>%</span><span>Qtd.</span></div>
          <bar-list :items="topN(data.produto, 15)" show-count count-label="unidade(s)" />
        </q-card-section>
      </q-card>

      <div class="text-caption text-grey-7">
        Considera as notas autorizadas da consulta atual ({{ data.kpi.vendas }} venda(s)); canceladas e inutilizadas
        ficam de fora. Valores por item já descontam o desconto do item; pagamentos já descontam o troco.
        <template v-if="data.kpi.semXml"> {{ data.kpi.semXml }} nota(s) sem XML legível não entraram.</template>
      </div>
    </template>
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
const data = computed(() => {
  const d = buildDashboard(rows.value)
  d.kpi.faturamentoItens = d.cfop.reduce((s, i) => s + i.value, 0)
  return d
})

const periodLabel = computed(() => {
  const p = queryStore.consultedPeriod
  if (!p) return ''
  const br = (iso) => iso.split('-').reverse().join('/')
  return `${br(p.dataInicial)} a ${br(p.dataFinal)}`
})

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 })
const money = (v) => brl.format(v ?? 0)
const shortMoney = (v) => {
  if (Math.abs(v) >= 1_000_000) return `R$ ${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`
  if (Math.abs(v) >= 1000) return `R$ ${(v / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil`
  return `R$ ${int.format(v)}`
}

const kpis = computed(() => {
  const k = data.value.kpi
  return [
    { label: 'Faturamento', icon: 'payments', value: money(k.faturamento) },
    { label: 'Vendas', icon: 'receipt_long', value: int.format(k.vendas) },
    { label: 'Ticket médio', icon: 'sell', value: money(k.ticketMedio) },
    { label: 'Itens vendidos', icon: 'restaurant', value: int.format(k.itens) },
    { label: 'Descontos', icon: 'percent', value: money(k.descontos) },
    { label: 'Tributos aprox.', icon: 'account_balance', value: money(k.tributos), hint: 'Lei 12.741' },
    { label: 'Canceladas', icon: 'block', value: int.format(k.canceladas), hint: money(k.valorCanceladas) }
  ]
})

// Paleta categórica validada (ordem fixa, nunca reciclada): azul, laranja,
// água, amarelo, magenta, verde, violeta, vermelho. 9+ formas viram "Outros".
const CATEGORICAL = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647']
const SERIES_1 = '#257de0'
const TEXT = '#191919'
const TEXT_2 = '#666666'
const GRID = '#e6e8eb'

const paymentItems = computed(() => topN(data.value.pagamento, 7))

const baseTooltip = {
  backgroundColor: '#ffffff',
  borderColor: '#e0e0e0',
  textStyle: { color: TEXT, fontSize: 12 },
  extraCssText: 'box-shadow: 0 2px 8px rgba(0,0,0,.12); border-radius: 6px;'
}

function columnOption (points, labelInterval = 0) {
  return {
    animationDuration: 500,
    grid: { left: 64, right: 16, top: 24, bottom: 28 },
    tooltip: {
      ...baseTooltip,
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(37,125,224,0.08)' } },
      formatter: (params) => {
        const p = points[params[0].dataIndex]
        return `<b>${p.title ?? p.label}</b><br>${money(p.value)}<br><span style="color:${TEXT_2}">${p.count} venda(s)</span>`
      }
    },
    xAxis: {
      type: 'category',
      data: points.map((p) => p.label),
      axisTick: { show: false },
      axisLine: { lineStyle: { color: GRID } },
      axisLabel: { color: TEXT_2, interval: labelInterval }
    },
    yAxis: {
      type: 'value',
      splitNumber: 4,
      splitLine: { lineStyle: { color: GRID } },
      axisLabel: { color: TEXT_2, formatter: shortMoney }
    },
    series: [{
      type: 'bar',
      data: points.map((p) => p.value),
      barMaxWidth: 28,
      itemStyle: { color: SERIES_1, borderRadius: [4, 4, 0, 0] },
      emphasis: { itemStyle: { color: '#1b64be' } }
    }]
  }
}

const dayOption = computed(() => columnOption(data.value.porDia))
const hourOption = computed(() => columnOption(data.value.porHora))

const paymentOption = computed(() => {
  const items = paymentItems.value
  const total = items.reduce((s, i) => s + i.value, 0)
  return {
    animationDuration: 500,
    color: CATEGORICAL,
    tooltip: {
      ...baseTooltip,
      trigger: 'item',
      formatter: (p) => `<b>${p.name}</b><br>${money(p.value)} · ${p.percent.toLocaleString('pt-BR')}%<br>` +
        `<span style="color:${TEXT_2}">${items[p.dataIndex].count} pagamento(s)</span>`
    },
    legend: { orient: 'vertical', right: 8, top: 'middle', textStyle: { color: TEXT }, icon: 'circle' },
    series: [{
      type: 'pie',
      radius: ['52%', '78%'],
      center: ['34%', '50%'],
      // 2px de superfície entre as fatias.
      itemStyle: { borderColor: '#ffffff', borderWidth: 2, borderRadius: 4 },
      label: {
        show: true,
        position: 'center',
        formatter: () => `{v|${shortMoney(total)}}\n{l|total}`,
        rich: { v: { fontSize: 16, fontWeight: 600, color: TEXT }, l: { fontSize: 11, color: TEXT_2 } }
      },
      emphasis: { scale: true, scaleSize: 4 },
      data: items.map((i) => ({ name: i.label, value: Number(i.value.toFixed(2)) }))
    }]
  }
})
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
}
.card-subtitle {
  font-size: 13px;
  font-weight: 600;
  color: #444;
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
