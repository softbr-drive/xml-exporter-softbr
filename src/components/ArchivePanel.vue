<template>
  <div>
    <div class="row items-center justify-between q-mb-sm">
      <div class="text-subtitle2">Cópia diária dos XMLs (acervo)</div>
      <q-toggle
        :model-value="status.enabled"
        :disable="saving"
        label="Ligada"
        left-label
        dense
        @update:model-value="setEnabled"
      />
    </div>
    <div class="text-caption text-grey q-mb-sm">
      Uma vez por dia, mesmo sem abrir o app, copia de cada conexão os XMLs do mês atual e do anterior
      para esta pasta. Se um caixa estiver desligado no dia do envio, as notas dele saem do acervo.
      Guarda os últimos 5 anos.
    </div>

    <q-input :model-value="status.folder" :title="status.folder" readonly filled dense label="Pasta do acervo">
      <template #append>
        <q-btn flat dense round icon="folder_open" aria-label="Abrir pasta" @click="openFolder">
          <q-tooltip>Abrir pasta</q-tooltip>
        </q-btn>
        <q-btn flat dense round icon="drive_file_move" aria-label="Trocar pasta" @click="chooseFolder">
          <q-tooltip>Trocar pasta</q-tooltip>
        </q-btn>
      </template>
    </q-input>

    <q-list v-if="results.length" dense bordered separator class="rounded-borders q-mt-sm">
      <q-item v-for="r in results" :key="r.id">
        <q-item-section avatar>
          <q-icon :name="r.ok ? 'check_circle' : 'error'" :color="r.ok ? 'positive' : 'negative'" />
        </q-item-section>
        <q-item-section>
          <q-item-label>{{ r.name }}</q-item-label>
          <q-item-label caption>
            <template v-if="r.ok">
              Copiado {{ formatDate(r.at) }} · {{ r.novos }} nova(s), {{ r.atualizados }} atualizada(s)
            </template>
            <template v-else>
              Falhou {{ formatDate(r.at) }} (tenta de novo na próxima abertura){{ r.lastSuccess ? ` · última cópia ${formatDate(r.lastSuccess)}` : ' · nunca copiado' }}
            </template>
          </q-item-label>
        </q-item-section>
      </q-item>
    </q-list>
    <div v-else class="text-caption text-grey q-mt-sm">Nenhuma cópia feita ainda.</div>

    <q-btn
      flat
      dense
      icon="sync"
      label="Copiar agora"
      class="q-mt-sm"
      :loading="running"
      :disable="!status.enabled"
      @click="runNow"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useQuasar } from 'quasar'

const $q = useQuasar()
const status = ref({ enabled: true, folder: '', results: {} })
const running = ref(false)
const saving = ref(false)

const results = computed(() => Object.entries(status.value.results ?? {}).map(([id, r]) => ({ id, ...r })))

function formatDate (iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
}

async function load () {
  status.value = await window.api.archive.status()
}

async function setEnabled (value) {
  saving.value = true
  try {
    status.value = await window.api.archive.setEnabled(value)
  } finally {
    saving.value = false
  }
}

async function chooseFolder () {
  status.value = await window.api.archive.chooseFolder()
  $q.notify({ type: 'info', message: 'As próximas cópias vão para a nova pasta. O acervo antigo continua onde estava.' })
}

async function openFolder () {
  const error = await window.api.archive.openFolder()
  if (error) $q.notify({ type: 'warning', message: error })
}

async function runNow () {
  running.value = true
  try {
    status.value = await window.api.archive.runNow()
    const falhas = results.value.filter((r) => !r.ok).length
    $q.notify(falhas
      ? { type: 'warning', message: `${falhas} conexão(ões) não puderam ser copiadas.` }
      : { type: 'positive', message: 'Cópia concluída.' })
  } finally {
    running.value = false
  }
}

onMounted(load)
</script>
