<template>
  <q-layout view="lHh Lpr lFf">
    <q-header elevated>
      <q-toolbar>
        <q-toolbar-title class="row items-center no-wrap">
          <!-- Marca do produto (fixa); a logo da Software House fica no botão de suporte. -->
          <img :src="totvsLogo" alt="TOTVS" class="totvs-header-logo q-mr-md">
          <span>TOTVS Food Xml</span>
          <q-chip v-if="appVersion" dense outline color="white" text-color="white" class="q-ml-sm">
            v{{ appVersion }}
          </q-chip>
        </q-toolbar-title>

        <!-- Atualização já baixada: instala sozinha (sem janela) ao fechar o sistema. -->
        <div v-if="updateReady" class="row items-center no-wrap q-mr-sm text-caption">
          <q-icon name="update" size="18px" class="q-mr-xs" />
          <span>Versão {{ updateVersion }} será instalada ao fechar</span>
          <q-btn flat dense no-caps size="sm" label="Instalar agora" class="q-ml-xs" @click="installUpdate" />
          <q-tooltip>
            A atualização já foi baixada e será instalada automaticamente, sem tela de instalação,
            na próxima vez que o sistema for fechado. "Instalar agora" fecha, instala e reabre.
          </q-tooltip>
        </div>

        <!-- Cliente (empresa licenciada): nome fantasia e CNPJ. -->
        <div
          v-if="company.name || company.razaoSocial || company.cnpj"
          class="header-company column items-end q-mr-md gt-sm cursor-pointer"
          @click="$router.push('/empresas')"
        >
          <q-tooltip>{{ profileCount > 1 ? 'Trocar de empresa' : 'Empresas' }}</q-tooltip>
          <div class="text-weight-medium ellipsis full-width text-right">{{ company.name || company.razaoSocial }}</div>
          <div v-if="company.cnpj" class="text-caption header-caption">CNPJ {{ formatCnpj(company.cnpj) }}</div>
        </div>

        <!-- Suporte: WhatsApp da Software House. -->
        <q-btn
          v-if="supportPhone"
          unelevated
          no-caps
          dense
          class="support-btn q-mr-sm q-px-sm"
          @click="openSupport"
        >
          <img
            v-if="settingsStore.softwareHouse.logo"
            :src="settingsStore.softwareHouse.logo"
            :alt="softwareHouseName"
            class="support-logo q-mr-sm"
          >
          <q-icon :name="mdiWhatsapp" size="22px" class="whatsapp-icon q-mr-xs" />
          <div class="column items-start text-left">
            <span class="text-caption support-label">Suporte {{ softwareHouseName }}</span>
            <span class="text-weight-medium">{{ supportPhone }}</span>
          </div>
          <q-tooltip>Falar com o suporte pelo WhatsApp</q-tooltip>
        </q-btn>

        <q-btn flat dense round icon="settings" aria-label="Menu">
          <q-menu anchor="bottom right" self="top right">
            <q-list style="min-width: 220px">
              <q-item v-close-popup clickable to="/" exact>
                <q-item-section avatar><q-icon name="receipt_long" /></q-item-section>
                <q-item-section>Dashboard Fiscal</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/dashboard">
                <q-item-section avatar><q-icon name="insights" /></q-item-section>
                <q-item-section>Dashboard Gerencial</q-item-section>
              </q-item>

              <q-separator />
              <q-item-label header>Configurações</q-item-label>

              <q-item v-close-popup clickable to="/empresas">
                <q-item-section avatar><q-icon name="storefront" /></q-item-section>
                <q-item-section>Empresas</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/company">
                <q-item-section avatar><q-icon name="business" /></q-item-section>
                <q-item-section>Empresa</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/connections">
                <q-item-section avatar><q-icon name="dns" /></q-item-section>
                <q-item-section>Conexões</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/export">
                <q-item-section avatar><q-icon name="folder_zip" /></q-item-section>
                <q-item-section>Pastas</q-item-section>
              </q-item>

              <q-item v-close-popup clickable to="/settings/software-house">
                <q-item-section avatar><q-icon name="code" /></q-item-section>
                <q-item-section>Software House</q-item-section>
              </q-item>
            </q-list>
          </q-menu>
        </q-btn>
      </q-toolbar>
    </q-header>

    <!-- Atualização baixada: instala sozinha em 10 s, a não ser que o usuário recuse. -->
    <q-dialog v-model="updateDialog" persistent>
      <q-card style="min-width: 380px">
        <q-card-section class="row items-center no-wrap">
          <q-icon name="system_update" color="primary" size="40px" class="q-mr-md" />
          <div>
            <div class="text-subtitle1 text-weight-medium">Nova versão {{ updateVersion }} disponível</div>
            <div>O sistema será atualizado e reaberto em <b>{{ countdown }}</b> segundo(s).</div>
          </div>
        </q-card-section>
        <q-linear-progress :value="countdown / UPDATE_COUNTDOWN" color="primary" />
        <q-card-actions align="right">
          <q-btn flat no-caps label="Não, atualizar depois" @click="postponeUpdate" />
          <q-btn unelevated no-caps color="primary" label="Atualizar agora" @click="installUpdate" />
        </q-card-actions>
      </q-card>
    </q-dialog>

    <q-page-container>
      <router-view />
    </q-page-container>

    <!-- Rodapé fino com a marca TOTVS Chef à direita. -->
    <q-footer bordered class="bg-white app-footer">
      <div class="row items-center no-wrap q-px-md footer-row">
        <!-- A tela inicial coloca aqui o ENVIAR, o DOWNLOAD e o andamento. -->
        <div id="footer-acoes" class="col row items-center justify-end no-wrap q-gutter-sm q-mr-md" />
        <img :src="totvsChefLogo" alt="TOTVS Chef" class="footer-logo">
      </div>
    </q-footer>
  </q-layout>
</template>

<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useQuasar } from 'quasar'
import { mdiWhatsapp } from '@quasar/extras/mdi-v7'
import totvsLogo from '@/assets/totvs-logo-white.png'
import totvsChefLogo from '@/assets/totvs-chef-logo.png'
import { useSettingsStore } from '@/stores/settings-store'
import { useQueryStore } from '@/stores/query-store'
import { formatCnpj, formatPhone } from '@/utils/validators'

const $q = useQuasar()
const settingsStore = useSettingsStore()
const updateReady = ref(false)
const updateVersion = ref('')
const appVersion = ref('')
const queryStore = useQueryStore()

// Atualização automática: ao terminar o download, avisa e instala em
// UPDATE_COUNTDOWN segundos. "Não" deixa pra instalar ao fechar o sistema.
// Se a tela estiver no meio de consulta/validação/envio, espera terminar.
const UPDATE_COUNTDOWN = 10
const updateDialog = ref(false)
const countdown = ref(UPDATE_COUNTDOWN)
let countdownTimer = null
let updatePostponed = false

function startUpdateCountdown () {
  if (updatePostponed || updateDialog.value || queryStore.appBusy) return
  countdown.value = UPDATE_COUNTDOWN
  updateDialog.value = true
  countdownTimer = setInterval(() => {
    countdown.value--
    if (countdown.value <= 0) {
      clearInterval(countdownTimer)
      installUpdate()
    }
  }, 1000)
}

function postponeUpdate () {
  clearInterval(countdownTimer)
  updatePostponed = true
  updateDialog.value = false
}

watch(() => queryStore.appBusy, (value) => {
  if (!value && updateReady.value) startUpdateCountdown()
})

const company = computed(() => settingsStore.company ?? {})
const profileCount = ref(1)
window.api.profiles.list().then((r) => { profileCount.value = r.profiles.length }).catch(() => {})
const softwareHouseName = computed(() => String(settingsStore.softwareHouse?.name ?? '').trim())
const supportPhone = computed(() => {
  const digits = String(settingsStore.softwareHouse?.whatsapp ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? formatPhone(digits) : ''
})

async function openSupport () {
  const result = await window.api.settings.openSupportWhatsapp()
  if (!result?.ok && result?.message) $q.notify({ type: 'warning', message: result.message })
}

function installUpdate () {
  clearInterval(countdownTimer)
  window.api.app.installUpdate()
}

let unsubscribeDownloaded

onMounted(async () => {
  appVersion.value = await window.api.app.getVersion()
  await Promise.all([settingsStore.loadSoftwareHouse(), settingsStore.loadCompany()])

  // O download é automático (processo main); aqui só avisa quando terminou.
  unsubscribeDownloaded = window.api.app.onUpdateDownloaded((info) => {
    updateVersion.value = info?.version ?? ''
    updateReady.value = true
    startUpdateCountdown()
  })
})

onUnmounted(() => {
  unsubscribeDownloaded?.()
  clearInterval(countdownTimer)
})
</script>

<style scoped>
/* Fundo branco: a logo pode ter cores que somem no azul do cabeçalho. */
.totvs-header-logo {
  height: 26px;
  object-fit: contain;
}
.software-house-logo {
  height: 32px;
  max-width: 140px;
  object-fit: contain;
  background: white;
  border-radius: 4px;
  padding: 2px 4px;
}

.header-company {
  max-width: 280px;
  line-height: 1.2;
}

.header-caption {
  opacity: 0.85;
}

.app-footer {
  min-height: 52px;
}
.footer-row {
  min-height: 52px;
}
.footer-logo {
  height: 32px;
}

/* Logo da Software House dentro do botão de suporte. */
.support-logo {
  height: 28px;
  max-width: 96px;
  object-fit: contain;
}

/* Fundo branco pro verde do WhatsApp aparecer no azul do cabeçalho. */
.support-btn {
  background: white;
  color: #1f2937;
  border-radius: 6px;
  line-height: 1.15;
}

.support-label {
  max-width: 230px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #6b7280;
}

.whatsapp-icon {
  color: #25d366;
}
</style>
