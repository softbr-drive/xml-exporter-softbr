<template>
  <q-page class="q-pa-md">
    <!-- Conteúdo centralizado, ocupando as 6 colunas do meio (de 12) em telas grandes. -->
    <div class="row justify-center">
      <div class="col-12 col-md-8 col-lg-6">
        <div class="row items-center q-mb-md">
          <q-btn flat dense round icon="arrow_back" to="/" aria-label="Voltar" />
          <div class="text-h6 q-ml-sm">Empresa</div>
        </div>

        <q-banner v-if="setup" dense rounded class="bg-blue-1 text-primary q-mb-md">
          <template #avatar><q-icon name="waving_hand" /></template>
          Configuração inicial: confira os dados da empresa e informe o e-mail do contador.
        </q-banner>

        <!-- CNPJ e razão social vêm do emitente dos XMLs dos caixas. -->
        <q-banner v-if="detecting" dense rounded class="bg-grey-2 q-mb-md">
          <template #avatar><q-spinner color="primary" size="22px" /></template>
          Buscando o CNPJ e a razão social nos XMLs dos caixas…
        </q-banner>
        <q-banner v-else-if="detectError" dense rounded class="bg-orange-1 text-orange-10 q-mb-md">
          <template #avatar><q-icon name="warning" /></template>
          {{ detectError }}
          <template #action>
            <q-btn flat dense no-caps icon="refresh" label="Tentar de novo" @click="detect" />
            <q-btn flat dense no-caps icon="dns" label="Conexões" :to="{ path: '/settings/connections', query: setup ? { setup: '1' } : {} }" />
            <q-btn flat dense no-caps icon="lock_open" label="Informar manualmente" @click="loginOpen = true" />
          </template>
        </q-banner>
        <q-banner v-if="outros.length" dense rounded class="bg-orange-1 text-orange-10 q-mb-md">
          <template #avatar><q-icon name="info" /></template>
          Os XMLs também têm notas de outro(s) CNPJ:
          {{ outros.map((o) => `${formatCnpj(o.cnpj)} (${o.notas} nota(s))`).join(', ') }}.
          Foi usado o que tem mais notas.
        </q-banner>
        <support-login-dialog v-model="loginOpen" @unlocked="manual = true" />

        <q-form class="q-gutter-sm" @submit="save">
          <cnpj-input
            v-model="form.cnpj"
            filled
            dense
            label="CNPJ"
            :readonly="!manual"
            :hint="manual ? '' : 'Lido dos XMLs dos caixas.'"
            :rules="[
              (v) => !setup || !!v || 'Informe o CNPJ',
              (v) => !v || isValidCnpj(v) || 'CNPJ inválido'
            ]"
            @update:model-value="onCnpjInput"
          >
            <template v-if="!manual" #append>
              <q-btn flat dense round icon="sync" :loading="detecting" aria-label="Buscar nos XMLs" @click="detect">
                <q-tooltip>Buscar de novo nos XMLs</q-tooltip>
              </q-btn>
            </template>
          </cnpj-input>

          <q-input
            v-model="form.razaoSocial"
            filled
            dense
            label="Razão Social"
            :readonly="!manual"
          />

          <q-input
            v-model="form.name"
            filled
            dense
            label="Fantasia"
            :loading="lookingUp"
            hide-bottom-space
          />

          <q-input
            v-model="form.email"
            filled
            dense
            type="email"
            label="Email"
            hint="Recebe uma cópia do envio dos XMLs, junto com o contador e a Software House."
            :rules="[(v) => !v || isValidEmail(v) || 'Email inválido']"
          >
            <template #prepend><q-icon name="mail" size="18px" /></template>
          </q-input>

          <!-- Contador: só o email (quem recebe os XMLs todo mês). -->
          <q-input
            v-model="accountantEmail"
            filled
            dense
            type="email"
            label="E-mail do Contador"
            hint="Recebe os XMLs da empresa todo mês."
            :rules="[
              (v) => !setup || !!String(v ?? '').trim() || 'Informe o e-mail do contador',
              (v) => !v || isValidEmail(v) || 'Email inválido'
            ]"
          >
            <template #prepend><q-icon name="contact_mail" size="18px" /></template>
          </q-input>
          <div v-if="otherAccountants.length && !accountantEmail" class="row items-center q-gutter-sm">
            <span class="text-caption text-grey-8">Usar o de outra empresa:</span>
            <q-btn
              v-for="o in otherAccountants"
              :key="o.id"
              outline
              dense
              no-caps
              color="primary"
              :label="o.label"
              @click="accountantEmail = o.email"
            />
          </div>

          <q-input
            :model-value="licenseLabel"
            filled
            dense
            readonly
            label="Validade da licença"
            hint="90 dias a contar da instalação."
            :input-class="licenseExpired ? 'text-negative text-weight-medium' : ''"
          />

          <div>
            <q-btn type="submit" color="primary" :label="setup ? 'Salvar e continuar' : 'Salvar'" :loading="saving" />
          </div>
        </q-form>
      </div>
    </div>
  </q-page>
</template>

<script setup>
import { reactive, ref, computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useQuasar } from 'quasar'
import { useSettingsStore } from '@/stores/settings-store'
import { formatCnpj, isValidCnpj, isValidEmail } from '@/utils/validators'
import SupportLoginDialog from '@/components/SupportLoginDialog.vue'
import CnpjInput from '@/components/CnpjInput.vue'
import { nextSetupLocation } from '@/utils/setup'

const $q = useQuasar()
const route = useRoute()
const router = useRouter()
const settingsStore = useSettingsStore()

// Aberta pela configuração inicial (ver router/index.js): CNPJ obrigatório
// e, ao salvar, segue pra próxima tela pendente.
const setup = computed(() => !!route.query.setup)

const form = reactive({ cnpj: '', razaoSocial: '', name: '', email: '' })
const accountantEmail = ref('')
const otherAccountants = ref([])
const detecting = ref(false)
const detectError = ref('')
const outros = ref([])
const loginOpen = ref(false)
// CNPJ/razão social digitados à mão: só com o login do suporte (sem XML pra ler).
const manual = ref(false)

async function detect () {
  detecting.value = true
  detectError.value = ''
  try {
    const result = await window.api.settings.detectCompanyFromXml()
    if (result?.error) {
      detectError.value = result.error
      return
    }
    form.cnpj = result.cnpj
    form.razaoSocial = result.razaoSocial ?? ''
    if (!form.name) form.name = result.fantasia || result.razaoSocial || ''
    outros.value = result.outros ?? []
  } finally {
    detecting.value = false
  }
}
const saving = ref(false)
const lookingUp = ref(false)

// Ao completar um CNPJ válido, busca o nome fantasia e preenche o campo.
// Só sobrescreve se a consulta retornar algo, pra não apagar edição manual à toa.
async function onCnpjInput (value) {
  if (!value || value.length !== 14 || !isValidCnpj(value)) return
  lookingUp.value = true
  try {
    const name = await window.api.settings.lookupCnpj(value)
    if (name && form.cnpj === value) form.name = name
  } finally {
    lookingUp.value = false
  }
}

// Validade da licença: 90 dias a contar da instalação (só informativo).
const license = ref(null)
const licenseLabel = computed(() => {
  if (!license.value?.validUntil) return '—'
  const fim = new Date(license.value.validUntil)
  const data = fim.toLocaleDateString('pt-BR')
  const dias = Math.ceil((fim - new Date()) / 86_400_000)
  return dias >= 0 ? `${data} (faltam ${dias} dia(s))` : `Vencida em ${data}`
})
const licenseExpired = computed(() => !!license.value?.validUntil && new Date(license.value.validUntil) < new Date())

async function save () {
  saving.value = true
  try {
    await settingsStore.saveCompany({ ...form, email: form.email.trim() })
    // Contador: só o email; o resto do cadastro (envio automático etc.) fica como está.
    await settingsStore.saveAccountant({ ...settingsStore.accountant, email: String(accountantEmail.value ?? '').trim() })
    $q.notify({ type: 'positive', message: 'Dados da empresa salvos.' })
    if (setup.value) await router.push(await nextSetupLocation())
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  await settingsStore.load()
  Object.assign(form, settingsStore.company)
  accountantEmail.value = settingsStore.accountant?.email ?? ''
  license.value = await window.api.settings.getLicense()
  try {
    const { active, profiles } = await window.api.profiles.list()
    otherAccountants.value = [...new Map(profiles
      .filter((p) => p.id !== active && p.accountant?.email)
      .map((p) => [p.accountant.email, { id: p.id, email: p.accountant.email, label: `${p.accountant.email} (${p.company?.name || p.company?.razaoSocial || 'empresa'})` }])).values()]
  } catch { /* sem outras empresas */ }
  // Sem CNPJ ainda: busca nos XMLs sozinho.
  if (!form.cnpj) await detect()
})
</script>
