<template>
  <q-layout view="lHh Lpr lFf">
    <q-header elevated>
      <q-toolbar>
        <q-toolbar-title class="row items-center no-wrap">
          <img
            v-if="settingsStore.softwareHouse.logo"
            :src="settingsStore.softwareHouse.logo"
            :alt="settingsStore.softwareHouse.name"
            class="software-house-logo q-mr-sm"
          >
          <div class="company-heading">
            <div class="text-weight-bold ellipsis">{{ companyName || 'TOTVS Chef | XML' }}</div>
            <div v-if="companyName && companyCnpj" class="text-caption">{{ companyCnpj }}</div>
          </div>
          <q-chip v-if="appVersion" dense outline color="white" text-color="white" class="q-ml-sm">
            v{{ appVersion }}
          </q-chip>
        </q-toolbar-title>

        <q-btn flat dense round icon="settings" aria-label="Menu" :disable="update.phase !== 'ready'">
          <q-menu anchor="bottom right" self="top right">
            <q-list style="min-width: 220px">
              <q-item v-close-popup clickable to="/" exact>
                <q-item-section avatar><q-icon name="receipt_long" /></q-item-section>
                <q-item-section>Notas fiscais</q-item-section>
              </q-item>

              <q-separator />
              <q-item-label header>Configurações</q-item-label>

              <q-item v-close-popup clickable to="/settings/connections">
                <q-item-section avatar><q-icon name="dns" /></q-item-section>
                <q-item-section>Conexões</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/export">
                <q-item-section avatar><q-icon name="folder_zip" /></q-item-section>
                <q-item-section>Pastas</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/company">
                <q-item-section avatar><q-icon name="business" /></q-item-section>
                <q-item-section>Empresa</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/accountant">
                <q-item-section avatar><q-icon name="contact_mail" /></q-item-section>
                <q-item-section>Contador</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/software-house">
                <q-item-section avatar><q-icon name="code" /></q-item-section>
                <q-item-section>Software House</q-item-section>
              </q-item>

              <q-separator />

              <q-item clickable :disable="checkingUpdate" @click="checkForUpdates">
                <q-item-section avatar>
                  <q-spinner v-if="checkingUpdate" color="primary" size="24px" />
                  <q-icon v-else name="system_update" />
                </q-item-section>
                <q-item-section>Verificar atualizações</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <q-page-container>
      <router-view v-if="update.phase === 'ready'" />
    </q-page-container>

    <q-dialog :model-value="update.phase !== 'ready'" persistent>
      <q-card class="q-pa-md" style="min-width: 360px" role="status" aria-live="polite">
        <q-card-section>
          <div class="text-h6">{{ update.phase === 'checking' && !update.version ? 'Verificando atualizações…' : 'Atualizando o aplicativo…' }}</div>
          <div v-if="update.phase === 'retrying'" class="q-mt-sm">
            {{ update.message }} Nova tentativa automática em instantes.
          </div>
          <div v-else-if="update.phase === 'installing'" class="q-mt-sm">Instalando a versão {{ update.version }} e reiniciando.</div>
          <q-linear-progress
            v-else
            class="q-mt-md"
            :indeterminate="typeof update.percent !== 'number'"
            :value="(update.percent ?? 0) / 100"
          />
        </q-card-section>
      </q-card>
    </q-dialog>
  </q-layout>
</template>

<script setup>
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { useSettingsStore } from '@/stores/settings-store'
import { formatCnpj } from '@/utils/validators'

const settingsStore = useSettingsStore()
const companyName = computed(() => settingsStore.company.name?.trim())
const companyCnpj = computed(() => formatCnpj(settingsStore.company.cnpj ?? ''))
const appVersion = ref('')
const update = ref({ phase: 'checking' })
let unsubscribeUpdate

onMounted(async () => {
  let receivedUpdate = false
  unsubscribeUpdate = window.api.app.onUpdateState((state) => {
    receivedUpdate = true
    update.value = state
  })
  const state = await window.api.app.getUpdateState()
  if (!receivedUpdate) update.value = state
  await Promise.all([
    settingsStore.loadCompany(),
    settingsStore.loadSoftwareHouse(),
    window.api.app.getVersion().then(version => { appVersion.value = version })
  ])
})

onUnmounted(() => unsubscribeUpdate?.())
</script>

<style scoped>
.company-heading { min-width: 0; line-height: 1.2; }

/* Fundo branco: a logo pode ter cores que somem no azul do cabeçalho. */
.software-house-logo {
  height: 32px;
  max-width: 140px;
  object-fit: contain;
  background: white;
  border-radius: 4px;
  padding: 2px 4px;
}
</style>
