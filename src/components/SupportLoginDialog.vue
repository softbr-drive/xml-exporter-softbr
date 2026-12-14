<template>
  <!-- Login do suporte no estilo do teclado de operador do TOTVS Chef:
       primeiro o Operador, depois a Senha. Aceita o teclado físico também
       (números, Enter, Backspace = Limpa, Esc = Fim). -->
  <q-dialog :model-value="modelValue" persistent @update:model-value="emit('update:modelValue', $event)" @show="reset">
    <div class="chef-login" tabindex="0" @keydown="onKey">
      <div class="chef-title">TOTVS Food Xml - {{ version }}</div>
      <div class="chef-panel">
        <div class="chef-label">{{ step === 'operador' ? 'Operador' : 'Senha' }}</div>
        <div class="chef-display">{{ step === 'operador' ? operador : '•'.repeat(senha.length) }}</div>
        <div v-if="erro" class="chef-erro">{{ erro }}</div>

        <div class="chef-keys">
          <button v-for="k in ['7', '8', '9']" :key="k" class="key num" @click="digit(k)">{{ k }}</button>
          <button class="key fim" @click="close">Fim</button>
          <button v-for="k in ['4', '5', '6']" :key="k" class="key num" @click="digit(k)">{{ k }}</button>
          <span />
          <button v-for="k in ['1', '2', '3']" :key="k" class="key num" @click="digit(k)">{{ k }}</button>
          <button class="key enter" :disabled="checking" @click="enter">Enter</button>
          <button class="key limpa" @click="clear">Limpa</button>
          <button class="key num" @click="digit('0')">0</button>
          <button class="key num" @click="digit(',')">,</button>
        </div>
      </div>
    </div>
  </q-dialog>
</template>

<script setup>
import { ref } from 'vue'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue', 'unlocked'])

const version = ref('')
window.api.app.getVersion().then((v) => { version.value = v })

const step = ref('operador')
const operador = ref('')
const senha = ref('')
const erro = ref('')
const checking = ref(false)

function reset () {
  step.value = 'operador'
  operador.value = ''
  senha.value = ''
  erro.value = ''
  // Foco no painel pra receber o teclado físico.
  setTimeout(() => document.querySelector('.chef-login')?.focus(), 50)
}

function digit (k) {
  erro.value = ''
  if (step.value === 'operador') {
    if (operador.value.length < 12) operador.value += k
  } else if (senha.value.length < 20) {
    senha.value += k
  }
}

function clear () {
  erro.value = ''
  if (step.value === 'operador') operador.value = ''
  else senha.value = ''
}

function close () {
  emit('update:modelValue', false)
}

async function enter () {
  if (step.value === 'operador') {
    if (!operador.value) return
    step.value = 'senha'
    return
  }
  checking.value = true
  try {
    const result = await window.api.settings.unlockSoftwareHouse({ operador: operador.value, senha: senha.value })
    if (result?.ok) {
      emit('unlocked')
      close()
    } else {
      erro.value = result?.message ?? 'Operador ou senha inválidos.'
      step.value = 'operador'
      operador.value = ''
      senha.value = ''
    }
  } finally {
    checking.value = false
  }
}

function onKey (e) {
  if (/^[0-9]$/.test(e.key)) digit(e.key)
  else if (e.key === ',') digit(',')
  else if (e.key === 'Enter') enter()
  else if (e.key === 'Backspace') clear()
  else if (e.key === 'Escape') close()
  else return
  e.preventDefault()
}
</script>

<style scoped>
.chef-login {
  width: 330px;
  background: #a9c6ec;
  border: 1px solid #7f9cc4;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
  outline: none;
  font-family: Arial, Helvetica, sans-serif;
}
.chef-title {
  background: #ffffff;
  color: #333;
  font-size: 13px;
  padding: 6px 8px;
  border-bottom: 1px solid #c9d6e8;
}
.chef-panel {
  margin: 10px;
  padding: 12px 14px 14px;
  border: 1px solid #8eaad3;
}
.chef-label {
  color: #00007f;
  font-weight: bold;
  font-size: 20px;
  margin-bottom: 4px;
}
.chef-display {
  background: #fff;
  border: 1px solid #7f9cc4;
  height: 44px;
  margin-bottom: 8px;
  font-size: 26px;
  line-height: 42px;
  padding: 0 8px;
  letter-spacing: 2px;
  overflow: hidden;
}
.chef-erro {
  color: #b00020;
  font-weight: bold;
  font-size: 13px;
  margin-bottom: 6px;
}
.chef-keys {
  display: grid;
  grid-template-columns: repeat(4, 62px);
  grid-auto-rows: 56px;
  gap: 10px;
  margin-top: 8px;
}
.key {
  border: 1px solid #2c4f8a;
  color: #e8f4ff;
  font-weight: bold;
  cursor: pointer;
  font-family: inherit;
}
.key:active {
  filter: brightness(0.85);
}
.num {
  font-size: 38px;
  background: linear-gradient(#5f86c9, #2f5aa3);
}
.fim {
  font-size: 18px;
  background: linear-gradient(#e0491f, #8e1a07);
  border-color: #6d1405;
}
.enter {
  grid-row: span 2;
  font-size: 20px;
  background: linear-gradient(#2a8a2a, #8ad88a);
  border-color: #1f6a1f;
  color: #fff;
}
.limpa {
  font-size: 18px;
  background: linear-gradient(#f39a4e, #c8611c);
  border-color: #8f4512;
}
</style>
