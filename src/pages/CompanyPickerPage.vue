<template>
  <!-- Multiempresa: escolha da empresa ao entrar (e pelo nome da empresa no
       cabeçalho). Cada empresa tem as próprias conexões e configurações. -->
  <q-page class="q-pa-md">
    <div class="row justify-center">
      <div class="col-12 col-md-8 col-lg-6">
        <div class="text-h6 q-mb-xs">Empresas</div>
        <div class="text-caption text-grey-7 q-mb-md">
          Clique numa empresa para entrar nela. No lápis, edite o nome fantasia e o e-mail do contador.
          Cada empresa tem as próprias conexões, pastas, contador e envios.
        </div>

        <q-list bordered separator class="rounded-borders">
          <q-item
            v-for="p in profiles"
            :key="p.id"
            clickable
            :active="p.id === active"
            active-class="bg-blue-1"
            class="q-py-md"
            @click="choose(p.id)"
          >
            <q-item-section avatar>
              <q-avatar color="primary" text-color="white" icon="storefront" />
            </q-item-section>
            <q-item-section>
              <q-item-label class="text-subtitle1 text-weight-medium">
                {{ p.company?.name || p.company?.razaoSocial || 'Empresa sem nome' }}
              </q-item-label>
              <q-item-label caption>
                <template v-if="p.company?.cnpj">CNPJ {{ formatCnpj(p.company.cnpj) }} · </template>
                {{ p.connections }} conexão(ões)
                <template v-if="p.company?.razaoSocial && p.company?.name && p.company.name !== p.company.razaoSocial">
                  · {{ p.company.razaoSocial }}
                </template>
              </q-item-label>
              <q-item-label caption :class="p.accountant?.email ? 'text-grey-8' : 'text-negative'">
                <q-icon name="mail" size="14px" class="q-mr-xs" />
                {{ p.accountant?.email ? `Contador: ${p.accountant.email}` : 'E-mail do contador não informado' }}
              </q-item-label>
            </q-item-section>
            <q-item-section side>
              <div class="row items-center no-wrap q-gutter-xs">
                <q-btn
                  flat
                  dense
                  round
                  icon="edit"
                  color="primary"
                  aria-label="Editar empresa"
                  @click.stop="edit(p)"
                >
                  <q-tooltip>Editar nome fantasia e e-mail do contador</q-tooltip>
                </q-btn>
                <q-btn
                  v-if="profiles.length > 1"
                  flat
                  dense
                  round
                  icon="delete"
                  color="grey-6"
                  aria-label="Excluir empresa"
                  @click.stop="askDelete(p)"
                >
                  <q-tooltip>Excluir empresa (login do suporte)</q-tooltip>
                </q-btn>
                <q-icon name="chevron_right" size="24px" color="grey-6" />
              </div>
            </q-item-section>
          </q-item>
        </q-list>

        <q-btn
          class="q-mt-md"
          outline
          color="primary"
          icon="add_business"
          label="Nova empresa"
          no-caps
          @click="create"
        />
        <div class="text-caption text-grey-7 q-mt-xs">
          A empresa nova começa pela configuração inicial: cadastre os caixas dela e o CNPJ vem dos XMLs.
        </div>
      </div>
    </div>
    <support-login-dialog v-model="loginOpen" @unlocked="confirmDelete" />

    <q-dialog v-model="editOpen">
      <q-card style="width: 480px; max-width: 92vw">
        <q-card-section class="row items-center q-pb-none">
          <q-icon name="storefront" size="24px" color="primary" class="q-mr-sm" />
          <div class="text-h6">Editar empresa</div>
        </q-card-section>
        <q-form @submit="saveEdit">
          <q-card-section class="q-gutter-md">
            <q-input :model-value="editCnpj" label="CNPJ" readonly hint="Vem dos XMLs da empresa." />
            <q-input :model-value="editRazao" label="Razão Social" readonly hint="Vem dos XMLs da empresa." />
            <q-input v-model="editName" label="Fantasia" autofocus />
            <q-input
              v-model="editCompanyEmail"
              type="email"
              label="E-mail da Empresa (cliente)"
              hint="Recebe uma cópia de cada envio dos XMLs, junto com o contador."
              :rules="[(v) => !v || isValidEmail(v) || 'E-mail inválido']"
            />
            <q-input
              v-model="editEmail"
              type="email"
              label="E-mail do Contador"
              hint="Recebe os XMLs da empresa todo mês."
              :rules="[(v) => !v || isValidEmail(v) || 'E-mail inválido']"
            />
          </q-card-section>
          <q-card-actions align="right">
            <q-btn v-close-popup flat no-caps label="Cancelar" />
            <q-btn type="submit" unelevated no-caps color="primary" label="Salvar" :loading="saving" />
          </q-card-actions>
        </q-form>
      </q-card>
    </q-dialog>
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { formatCnpj, isValidEmail } from '@/utils/validators'
import { useSettingsStore } from '@/stores/settings-store'
import SupportLoginDialog from '@/components/SupportLoginDialog.vue'

const $q = useQuasar()
const profiles = ref([])
const active = ref(null)
const loginOpen = ref(false)
let deleting = null
const settingsStore = useSettingsStore()

const editOpen = ref(false)
const saving = ref(false)
const editId = ref(null)
const editCnpj = ref('')
const editRazao = ref('')
const editName = ref('')
const editEmail = ref('')
const editCompanyEmail = ref('')

function edit (p) {
  editId.value = p.id
  editCnpj.value = p.company?.cnpj ? formatCnpj(p.company.cnpj) : 'Ainda não lido dos XMLs'
  editRazao.value = p.company?.razaoSocial || 'Ainda não lida dos XMLs'
  editName.value = p.company?.name || ''
  editEmail.value = p.accountant?.email || ''
  editCompanyEmail.value = p.company?.email || ''
  editOpen.value = true
}

async function saveEdit () {
  saving.value = true
  try {
    const result = await window.api.profiles.update(editId.value, { name: editName.value, accountantEmail: editEmail.value, companyEmail: editCompanyEmail.value })
    if (!result?.ok) {
      $q.notify({ type: 'negative', message: result?.message ?? 'Não foi possível salvar.' })
      return
    }
    // Empresa em uso: atualiza o cabeçalho e as telas já abertas.
    if (editId.value === active.value) await settingsStore.load()
    $q.notify({ type: 'positive', message: 'Empresa salva.' })
    editOpen.value = false
    await load()
  } finally {
    saving.value = false
  }
}

async function load () {
  const result = await window.api.profiles.list()
  profiles.value = result.profiles
  active.value = result.active
}

// Trocar de empresa recarrega a tela inteira com as configurações dela.
async function choose (id) {
  await window.api.profiles.setActive(id)
  window.location.hash = '#/'
  window.location.reload()
}

async function create () {
  await window.api.profiles.create()
  window.location.hash = '#/settings/connections?setup=1'
  window.location.reload()
}

function askDelete (p) {
  deleting = p
  $q.dialog({
    title: 'Excluir empresa',
    message: `Excluir "${p.company?.name || p.company?.razaoSocial || 'Empresa'}" e todas as configurações dela ` +
      '(conexões, pastas, contador, histórico)? O acervo de XMLs no disco não é apagado. ' +
      'Será pedido o login do suporte.',
    cancel: true,
    persistent: true
  }).onOk(() => { loginOpen.value = true })
}

async function confirmDelete () {
  if (!deleting) return
  const removedId = deleting.id
  const result = await window.api.profiles.remove(removedId)
  deleting = null
  if (!result?.ok) {
    $q.notify({ type: 'negative', message: result?.message ?? 'Não foi possível excluir.' })
    return
  }
  $q.notify({ type: 'positive', message: 'Empresa excluída.' })
  const eraAtiva = removedId === active.value
  await load()
  // Excluiu a empresa da tela: recarrega com a nova ativa.
  if (eraAtiva) window.location.reload()
}

onMounted(load)
</script>
