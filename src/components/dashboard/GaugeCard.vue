<template>
  <!-- Mostrador de painel (meia-lua com ponteiro), estilo cockpit. -->
  <section class="dash-card gauge-card">
    <div class="gauge-label">{{ label }}</div>
    <e-chart :option="option" :height="150" />
    <div class="gauge-value">{{ display }}</div>
    <div class="gauge-sub">{{ sub }}</div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import EChart from './EChart.vue'

const props = defineProps({
  label: { type: String, required: true },
  // 0 a 1: posição do ponteiro no mostrador.
  fraction: { type: Number, default: 0 },
  display: { type: String, default: '' },
  sub: { type: String, default: '' },
  color: { type: String, default: '#338ced' },
  // Faixas de alerta na borda: [[ate (0..1), cor], ...]
  bands: { type: Array, default: null },
  maxLabel: { type: String, default: '100%' }
})

const option = computed(() => {
  const f = Math.max(0, Math.min(1, Number(props.fraction) || 0))
  const series = [{
    type: 'gauge',
    startAngle: 180,
    endAngle: 0,
    min: 0,
    max: 1,
    radius: '118%',
    center: ['50%', '88%'],
    splitNumber: 10,
    progress: { show: true, width: 14, roundCap: true, itemStyle: { color: props.color, shadowBlur: 10, shadowColor: props.color } },
    axisLine: { roundCap: true, lineStyle: { width: 14, color: [[1, '#1c2a45']] } },
    axisTick: { distance: -30, length: 4, lineStyle: { color: '#5b6c88', width: 1 } },
    splitLine: { distance: -32, length: 9, lineStyle: { color: '#5b6c88', width: 2 } },
    axisLabel: {
      distance: 16,
      color: '#93a4be',
      fontSize: 10,
      formatter: (v) => (v === 0 ? '0' : v === 1 ? props.maxLabel : '')
    },
    pointer: { length: '58%', width: 4, itemStyle: { color: '#e8eef8' } },
    anchor: { show: true, size: 12, itemStyle: { color: '#0b1220', borderColor: '#e8eef8', borderWidth: 2 } },
    title: { show: false },
    detail: { show: false },
    animationDuration: 1200,
    data: [{ value: f }]
  }]
  if (props.bands?.length) {
    // Anel fino de faixas (verde/amarelo/vermelho) por fora do mostrador.
    series.push({
      type: 'gauge',
      startAngle: 180,
      endAngle: 0,
      min: 0,
      max: 1,
      radius: '128%',
      center: ['50%', '88%'],
      axisLine: { lineStyle: { width: 3, color: props.bands } },
      axisTick: { show: false },
      splitLine: { show: false },
      axisLabel: { show: false },
      pointer: { show: false },
      detail: { show: false },
      data: []
    })
  }
  return { series }
})
</script>

<style scoped>
.gauge-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
}
.gauge-label {
  font-size: 12px;
  color: #93a4be;
  text-transform: uppercase;
  letter-spacing: .08em;
  text-align: center;
}
.gauge-value {
  text-align: center;
  font-family: 'Space Grotesk', 'Segoe UI', sans-serif;
  font-size: 28px;
  font-weight: 600;
  color: #e8eef8;
  margin-top: 2px;
}
.gauge-sub {
  text-align: center;
  font-size: 12px;
  color: #93a4be;
  margin-top: 2px;
}
</style>
