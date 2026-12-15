<template>
  <v-chart class="echart" :option="option" :style="{ height: `${height}px` }" autoresize />
</template>

<script setup>
// Apache ECharts (Apache-2.0) via vue-echarts, importando só os módulos usados.
import { use } from 'echarts/core'
import { CanvasRenderer } from 'echarts/renderers'
import { BarChart, LineChart, PieChart, GaugeChart } from 'echarts/charts'
import { GridComponent, TooltipComponent, LegendComponent, MarkLineComponent } from 'echarts/components'
import VChart from 'vue-echarts'

use([CanvasRenderer, BarChart, LineChart, PieChart, GaugeChart, GridComponent, TooltipComponent, LegendComponent, MarkLineComponent])

defineProps({
  option: { type: Object, required: true },
  height: { type: Number, default: 260 }
})
</script>

<style scoped>
.echart {
  width: 100%;
}
</style>
