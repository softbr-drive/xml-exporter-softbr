<template>
  <!-- Multiempresa: escolha da empresa ao entrar (e pelo nome da empresa no
       cabeçalho). Cada empresa tem as próprias conexões e configurações. -->
  <q-page class="q-pa-md">
    <div class="row justify-center">
      <div class="col-12 col-md-8 col-lg-6">
        <div class="text-h6 q-mb-xs">Em qual empresa deseja entrar?</div>
        <div class="text-caption text-grey-7 q-mb-md">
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
            </q-item-section>
            <q-item-section side>
              <div class="row items-center no-wrap q-gutter-xs">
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
  </q-page>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useQuasar } from 'quasar'
import { formatCnpj } from '@/utils/validators'
import SupportLoginDialog from '@/components/SupportLoginDialog.vue'

const $q = useQuasar()
const profiles = ref([])
const active = ref(null)
const loginOpen = ref(false)
let deleting = null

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
