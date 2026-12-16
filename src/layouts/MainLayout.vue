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

        <!-- BNF: renova a licença do TOTVS Chef (mesmo processo do ícone BNF). -->
        <q-btn
          outline
          no-caps
          no-wrap
          color="white"
          icon="vpn_key"
          label="Ativar BNF"
          class="q-mr-md btn-bnf"
          :loading="bnfAbrindo"
          @click="ativarBnf"
        >
          <q-tooltip>Renova a licença do TOTVS Chef</q-tooltip>
        </q-btn>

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

        <q-btn flat dense round icon="settings" aria-label="Menu" :disable="update.phase !== 'ready'">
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

    <q-page-container>
      <router-view v-if="update.phase === 'ready'" />
    </q-page-container>

    <!-- Rodapé fino com a marca TOTVS Chef à direita. -->
    <q-footer bordered class="bg-white app-footer">
      <div class="row items-center no-wrap q-px-md footer-row">
        <!-- A tela inicial coloca aqui o ENVIAR, o DOWNLOAD e o andamento. -->
        <div id="footer-acoes" class="col row items-center no-wrap q-mr-md" />
        <img :src="totvsChefLogo" alt="TOTVS Chef" class="footer-logo">
      </div>
    </q-footer>

    <!-- Atualização obrigatória: bloqueia a tela até instalar a versão nova. -->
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
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useQuasar } from 'quasar'
import { mdiWhatsapp } from '@quasar/extras/mdi-v7'
import totvsLogo from '@/assets/totvs-logo-white.png'
import totvsChefLogo from '@/assets/totvs-chef-logo.png'
import { useSettingsStore } from '@/stores/settings-store'
import { formatCnpj, formatPhone } from '@/utils/validators'

const settingsStore = useSettingsStore()
const companyName = computed(() => settingsStore.company.name?.trim())
const companyCnpj = computed(() => formatCnpj(settingsStore.company.cnpj ?? ''))
const appVersion = ref('')
const $q = useQuasar()
const company = computed(() => settingsStore.company ?? {})
const profileCount = ref(1)
window.api.profiles.list().then((r) => { profileCount.value = r.profiles.length }).catch(() => {})
const softwareHouseName = computed(() => String(settingsStore.softwareHouse?.name ?? '').trim())
const supportPhone = computed(() => {
  const digits = String(settingsStore.softwareHouse?.whatsapp ?? '').replace(/\D/g, '')
  return digits.length >= 10 ? formatPhone(digits) : ''
})

// BNF fecha o TOTVS Chef (vendas abertas são interrompidas): confirma antes.
const bnfAbrindo = ref(false)
function ativarBnf () {
  $q.dialog({
    title: 'Ativar BNF',
    message: 'O BNF vai fechar o TOTVS Chef para renovar a licença. Termine a venda que estiver aberta antes de continuar.',
    ok: { label: 'Continuar', color: 'primary', unelevated: true, noCaps: true },
    cancel: { label: 'Cancelar', flat: true, noCaps: true }
  }).onOk(async () => {
    bnfAbrindo.value = true
    try {
      const res = await window.api.app.runBnf()
      if (!res?.ok) $q.notify({ type: 'negative', message: res?.message ?? 'Não foi possível abrir o BNF.' })
      else $q.notify({ type: 'info', message: 'BNF iniciado. Se o Windows pedir permissão, clique em Sim.' })
    } finally {
      setTimeout(() => { bnfAbrindo.value = false }, 3000)
    }
  })
}

async function openSupport () {
  const result = await window.api.settings.openSupportWhatsapp()
  if (!result?.ok && result?.message) $q.notify({ type: 'warning', message: result.message })
}

// Estado da atualização obrigatória (ver src-electron/ipc/updater.js).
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
.btn-bnf { font-weight: 600; }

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
