<template>
  <!-- Barras horizontais (uma série): rótulo, barra e valores na mesma linha.
       Os números ficam sempre visíveis (texto, não cor), e a linha inteira
       tem dica ao passar o mouse. -->
  <div class="bar-list">
    <div v-if="!items.length" class="text-grey text-caption q-pa-sm">Sem dados no período.</div>
    <div
      v-for="item in items"
      :key="item.label"
      class="bar-row"
    >
      <div class="bar-label ellipsis" :title="item.label">{{ item.label }}</div>
      <div class="bar-track">
        <div class="bar-fill" :style="{ width: widthOf(item) }" />
      </div>
      <div class="bar-value">{{ formatValue(item.value) }}</div>
      <div v-if="showShare" class="bar-share">{{ formatShare(item.value) }}</div>
      <div v-if="showCount" class="bar-count">{{ formatCount(item.count) }}</div>
      <q-tooltip anchor="top middle" self="bottom middle" :offset="[0, 4]">
        <div class="text-weight-medium">{{ item.label }}</div>
        <div>{{ formatValue(item.value) }} · {{ formatShare(item.value) }}</div>
        <div v-if="item.count !== undefined">{{ formatCount(item.count) }} {{ countLabel }}</div>
      </q-tooltip>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  // [{ label, value, count? }] já ordenados
  items: { type: Array, required: true },
  // total para o %, se diferente da soma dos itens (ex.: lista cortada no top 10)
  total: { type: Number, default: null },
  showShare: { type: Boolean, default: true },
  showCount: { type: Boolean, default: false },
  countLabel: { type: String, default: 'venda(s)' },
  money: { type: Boolean, default: true }
})

const max = computed(() => Math.max(0, ...props.items.map((i) => i.value)))
const sum = computed(() => props.total ?? props.items.reduce((s, i) => s + i.value, 0))

function widthOf (item) {
  if (!max.value) return '0'
  // Mínimo visível pra valor pequeno não sumir.
  return `max(3px, ${(item.value / max.value) * 100}%)`
}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
const int = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 })

function formatValue (v) {
  return props.money ? brl.format(v ?? 0) : int.format(v ?? 0)
}
function formatShare (v) {
  return sum.value ? `${((v / sum.value) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : '0%'
}
function formatCount (v) {
  return int.format(v ?? 0)
}
</script>

<style scoped>
.bar-list {
  --series-1: #257de0;
  --track: #f0f2f5;
}
.bar-row {
  display: grid;
  grid-template-columns: minmax(110px, 30%) 1fr auto auto auto;
  align-items: center;
  column-gap: 10px;
  padding: 3px 4px;
  border-radius: 4px;
  font-size: 13px;
}
.bar-row:hover {
  background: #f5f7fa;
}
.bar-label {
  color: #191919;
}
.bar-track {
  height: 12px;
  background: var(--track);
  border-radius: 4px;
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  background: var(--series-1);
  border-radius: 0 4px 4px 0;
}
.bar-value {
  min-width: 96px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #191919;
}
.bar-share,
.bar-count {
  min-width: 48px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #666666;
}
</style>
