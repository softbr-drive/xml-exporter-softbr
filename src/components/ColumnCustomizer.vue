<template>
  <q-dialog :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)">
    <q-card class="customizer">
      <q-card-section class="row items-center q-pb-sm">
        <q-icon name="view_column" size="24px" color="primary" class="q-mr-sm" />
        <div class="text-h6">Personalizar colunas</div>
        <q-space />
        <q-btn v-close-popup flat round dense icon="close" />
      </q-card-section>

      <q-card-section class="q-pt-none">
        <div class="row items-center q-gutter-sm">
          <q-input v-model="busca" dense outlined clearable class="col" placeholder="Pesquisar coluna pelo nome...">
            <template #prepend><q-icon name="search" /></template>
          </q-input>
          <q-btn flat dense no-caps icon="check_box" label="Marcar todas" @click="marcarTodas(true)" />
          <q-btn flat dense no-caps icon="check_box_outline_blank" label="Desmarcar todas" @click="marcarTodas(false)" />
          <q-btn flat dense no-caps icon="restart_alt" label="Restaurar padrão" color="primary" @click="restaurar" />
        </div>
        <div class="text-caption text-grey-7 q-mt-xs">
          {{ prefs.visible.length }} de {{ columns.length }} colunas visíveis. As mudanças valem na hora e ficam salvas neste computador.
        </div>
      </q-card-section>

      <q-separator />

      <div class="lista scroll">
        <div class="row items-center no-wrap linha cabecalho text-caption text-grey-8">
          <div class="cel-check" />
          <div class="col">Coluna</div>
          <div class="cel-ordem">Ordem</div>
          <div class="cel-fixar">Fixar</div>
          <div class="cel-largura">Largura (px)</div>
          <div class="cel-ordenar">Ordenar</div>
          <div class="cel-filtro">Filtro</div>
        </div>
        <div v-for="col in listadas" :key="col.name" class="row items-center no-wrap linha">
          <div class="cel-check">
            <q-checkbox :model-value="prefs.visible.includes(col.name)" dense @update:model-value="alternar(col.name)" />
          </div>
          <div class="col ellipsis" :class="{ 'text-grey-6': !prefs.visible.includes(col.name) }">{{ col.label }}</div>
          <div class="cel-ordem">
            <q-btn flat dense round size="sm" icon="arrow_upward" :disable="posicao(col.name) === 0" @click="mover(col.name, -1)">
              <q-tooltip>Subir</q-tooltip>
            </q-btn>
            <q-btn flat dense round size="sm" icon="arrow_downward" :disable="posicao(col.name) === prefs.order.length - 1" @click="mover(col.name, 1)">
              <q-tooltip>Descer</q-tooltip>
            </q-btn>
          </div>
          <div class="cel-fixar">
            <q-btn
              flat
              dense
              round
              size="sm"
              icon="push_pin"
              :color="prefs.pinned.includes(col.name) ? 'primary' : 'grey-6'"
              @click="fixar(col.name)"
            >
              <q-tooltip>{{ prefs.pinned.includes(col.name) ? 'Desafixar' : 'Fixar à esquerda (não some ao rolar)' }}</q-tooltip>
            </q-btn>
          </div>
          <div class="cel-largura">
            <q-input
              :model-value="widthOf(prefs, col.name)"
              type="number"
              dense
              borderless
              input-class="text-right"
              :min="40"
              :max="800"
              @update:model-value="largura(col.name, $event)"
            />
          </div>
          <div class="cel-ordenar">
            <q-btn
              flat
              dense
              round
              size="sm"
              :icon="prefs.sort.by === col.name ? (prefs.sort.desc ? 'arrow_downward' : 'arrow_upward') : 'swap_vert'"
              :color="prefs.sort.by === col.name ? 'primary' : 'grey-6'"
              @click="ordenar(col.name)"
            >
              <q-tooltip>
                {{ prefs.sort.by === col.name ? (prefs.sort.desc ? 'Decrescente (clique: crescente)' : 'Crescente (clique: decrescente)') : 'Ordenar por esta coluna' }}
              </q-tooltip>
            </q-btn>
          </div>
          <div class="cel-filtro">
            <q-input
              :model-value="prefs.filters[col.name] ?? ''"
              dense
              borderless
              clearable
              placeholder="contém..."
              @update:model-value="filtrar(col.name, $event)"
            />
          </div>
        </div>
        <div v-if="!listadas.length" class="q-pa-md text-grey-7">Nenhuma coluna com esse nome.</div>
      </div>

      <q-separator />
      <q-card-actions align="right">
        <q-btn v-close-popup unelevated no-caps color="primary" label="Concluir" />
      </q-card-actions>
    </q-card>
  </q-dialog>
</template>

<script setup>
import { ref, computed } from 'vue'
import { COLUMN_MAP, defaultPrefs, widthOf } from '@/utils/notaColumns'

// `prefs` é o objeto reativo da tela: cada mudança vale na hora e a tela
// salva sozinha (ver IndexPage).
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  prefs: { type: Object, required: true }
})
defineEmits(['update:modelValue'])

const busca = ref('')
const columns = computed(() => props.prefs.order.map((n) => COLUMN_MAP[n]).filter(Boolean))
const normaliza = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const listadas = computed(() => {
  const b = normaliza(busca.value).trim()
  return b ? columns.value.filter((col) => normaliza(col.label).includes(b)) : columns.value
})

const posicao = (name) => props.prefs.order.indexOf(name)

function alternar (name) {
  const v = props.prefs.visible
  props.prefs.visible = v.includes(name) ? v.filter((n) => n !== name) : [...v, name]
}
function marcarTodas (marcar) {
  // Com pesquisa, marca/desmarca só as colunas encontradas.
  const alvo = listadas.value.map((col) => col.name)
  const v = new Set(props.prefs.visible)
  for (const n of alvo) marcar ? v.add(n) : v.delete(n)
  props.prefs.visible = props.prefs.order.filter((n) => v.has(n))
}
function mover (name, delta) {
  const order = [...props.prefs.order]
  const i = order.indexOf(name)
  const j = i + delta
  if (i < 0 || j < 0 || j >= order.length) return
  ;[order[i], order[j]] = [order[j], order[i]]
  props.prefs.order = order
}
function fixar (name) {
  const p = props.prefs.pinned
  props.prefs.pinned = p.includes(name) ? p.filter((n) => n !== name) : [...p, name]
  if (!props.prefs.visible.includes(name)) props.prefs.visible = [...props.prefs.visible, name]
}
function largura (name, valor) {
  const n = Math.round(Number(valor))
  if (!Number.isFinite(n)) return
  props.prefs.widths = { ...props.prefs.widths, [name]: Math.min(800, Math.max(40, n)) }
}
function ordenar (name) {
  const s = props.prefs.sort
  props.prefs.sort = s.by === name ? { by: name, desc: !s.desc } : { by: name, desc: false }
}
function filtrar (name, valor) {
  const filters = { ...props.prefs.filters }
  if (valor) filters[name] = String(valor)
  else delete filters[name]
  props.prefs.filters = filters
}
function restaurar () {
  Object.assign(props.prefs, defaultPrefs())
  busca.value = ''
}
</script>

<style scoped>
.customizer {
  width: 880px;
  max-width: 95vw;
}
.lista {
  max-height: 60vh;
}
.linha {
  padding: 0 16px;
  min-height: 38px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.06);
}
.cabecalho {
  position: sticky;
  top: 0;
  background: #fafafa;
  z-index: 1;
}
.cel-check { width: 36px; }
.cel-ordem { width: 76px; text-align: center; }
.cel-fixar { width: 50px; text-align: center; }
.cel-largura { width: 90px; padding-right: 12px; }
.cel-ordenar { width: 64px; text-align: center; }
.cel-filtro { width: 170px; }
</style>
