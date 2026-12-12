import fs from 'node:fs'
import path from 'node:path'
import { CNPJ } from '../../src/utils/cnpj.js'

// Pacote da Software House: cada revenda distribui o MESMO instalador numa
// pasta junto com um software-house.txt (dados dela) e a logo. O instalador
// (src-electron/installer.nsh) copia esses arquivos para
// <pasta de instalação>/software-house/, e na primeira abertura o app usa
// eles para preencher a tela Software House no lugar dos dados da Softbr.
//
// Só preenche quando o cadastro da Software House está VAZIO: quem já usa o
// app mantém os dados que tem, mesmo reinstalando com o pacote de outra
// revenda. Atualização automática não traz o pacote, então também não mexe.
//
// Formato do software-house.txt (uma informação por linha, CHAVE=valor;
// linhas em branco e começando com # são ignoradas):
//   CNPJ=12.345.678/0001-90
//   NOME=Minha Software House
//   WHATSAPP=(67) 99999-9999
//   EMAIL=suporte@minhash.com.br
//   LOGO=logo.png

export const PACKAGE_DIR_NAME = 'software-house'
export const PACKAGE_TXT_NAME = 'software-house.txt'
// Nomes que o instalador copia (ver installer.nsh): a logo precisa ter um destes.
export const LOGO_FILE_NAMES = ['logo.png', 'logo.jpg', 'logo.jpeg', 'logo.webp', 'logo.svg']
// Mesmo limite da tela Software House: a logo fica embutida no config.json.
const LOGO_MAX_BYTES = 512 * 1024
const LOGO_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp'
}

// Dimensões da logo. No cabeçalho ela aparece com 32 px de altura e até
// 140 px de largura; o recomendado é uma logo horizontal de 400 x 100 px.
// SVG é vetor (sem pixels), por isso só passa pelo limite de tamanho em KB.
export const LOGO_LIMITS = { minWidth: 100, maxWidth: 1000, minHeight: 40, maxHeight: 500, maxRatio: 6 }

// Largura e altura lidas do cabeçalho do arquivo, sem biblioteca de imagem.
// Devolve null se não reconhecer o formato.
export function imageSize (buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504E47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
  }
  if (buf.length >= 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
    let i = 2
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xFF) { i++; continue }
      const marker = buf[i + 1]
      if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0xFF) { i += marker === 0xFF ? 1 : 2; continue }
      const len = buf.readUInt16BE(i + 2)
      // SOF0..SOF15, menos DHT (C4), JPG (C8) e DAC (CC).
      if (marker >= 0xC0 && marker <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(marker)) {
        return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) }
      }
      i += 2 + len
    }
    return null
  }
  if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16)
    if (chunk === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) }
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21)
      return { width: 1 + (b & 0x3FFF), height: 1 + ((b >> 14) & 0x3FFF) }
    }
    if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3FFF, height: buf.readUInt16LE(28) & 0x3FFF }
  }
  return null
}

// Mensagem de erro, ou null se a logo serve. `mime` decide se é vetor (SVG).
export function checkLogo (buf, mime) {
  if (buf.length > LOGO_MAX_BYTES) return 'maior que 512 KB'
  if (mime === 'image/svg+xml') return null
  const size = imageSize(buf)
  if (!size) return 'arquivo de imagem não reconhecido'
  const { width, height } = size
  const L = LOGO_LIMITS
  const fora = width < L.minWidth || width > L.maxWidth || height < L.minHeight || height > L.maxHeight
  if (fora || width / height > L.maxRatio) {
    return `tem ${width} x ${height} px; use entre ${L.minWidth} e ${L.maxWidth} px de largura, ` +
      `${L.minHeight} e ${L.maxHeight} px de altura, largura até ${L.maxRatio}x a altura (recomendado: 400 x 100 px)`
  }
  return null
}

// O Bloco de Notas pode salvar em UTF-8 (com ou sem BOM), UTF-16 ou ANSI.
function decodeText (buffer) {
  if (buffer[0] === 0xFF && buffer[1] === 0xFE) return buffer.subarray(2).toString('utf16le')
  if (buffer[0] === 0xFE && buffer[1] === 0xFF) {
    const swapped = Buffer.from(buffer.subarray(2))
    swapped.swap16()
    return swapped.toString('utf16le')
  }
  const utf8 = buffer.toString('utf8').replace(/^﻿/, '')
  // Caractere inválido em UTF-8: era ANSI (Windows-1252), ex.: "Informática".
  return utf8.includes('�') ? buffer.toString('latin1') : utf8
}

// Só lê o texto e valida; não toca em disco. Devolve os campos no formato que
// a tela Software House grava (CNPJ e telefone só com dígitos) e a lista de
// avisos do que foi descartado. Campo inválido fica vazio — o cadastro
// incompleto faz a configuração inicial abrir a tela pra pessoa completar.
export function parseSoftwareHouseTxt (text) {
  const values = {}
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq < 1) continue
    const key = line.slice(0, eq).trim().toUpperCase()
    values[key] = line.slice(eq + 1).trim()
  }

  const warnings = []
  const data = { cnpj: '', name: '', whatsapp: '', email: '' }

  const cnpj = String(values.CNPJ ?? '').toUpperCase().replace(/[\s./-]/g, '')
  if (cnpj && CNPJ.isValid(cnpj)) data.cnpj = cnpj
  else if (cnpj) warnings.push(`CNPJ "${values.CNPJ}" inválido.`)

  data.name = String(values.NOME ?? '').slice(0, 120)

  let phone = String(values.WHATSAPP ?? values.TELEFONE ?? '').replace(/\D/g, '')
  if (phone.length >= 12 && phone.startsWith('55')) phone = phone.slice(2)
  if (phone && /^\d{10,11}$/.test(phone)) data.whatsapp = phone
  else if (phone) warnings.push(`WhatsApp "${values.WHATSAPP ?? values.TELEFONE}" inválido (use DDD + número).`)

  const email = String(values.EMAIL ?? '').toLowerCase()
  if (email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) data.email = email
  else if (email) warnings.push(`Email "${values.EMAIL}" inválido.`)

  return { data, logoName: values.LOGO ? path.basename(values.LOGO) : '', warnings }
}

function readLogo (dir, logoName) {
  // O nome do LOGO= primeiro; senão, qualquer logo.* que o instalador copiou.
  const candidates = [...new Set([logoName, ...LOGO_FILE_NAMES].filter(Boolean))]
  for (const name of candidates) {
    const file = path.join(dir, name)
    if (!fs.existsSync(file)) continue
    const mime = LOGO_MIME_TYPES[path.extname(name).toLowerCase()]
    if (!mime) return { warning: `Logo "${name}": formato não suportado (use PNG, JPG, SVG ou WebP).` }
    const data = fs.readFileSync(file)
    const problema = checkLogo(data, mime)
    if (problema) return { warning: `Logo "${name}" ${problema}.` }
    return { logo: `data:${mime};base64,${data.toString('base64')}` }
  }
  return logoName ? { warning: `Logo "${logoName}" não encontrada no pacote.` } : {}
}

// Lê o pacote da pasta de instalação, se existir. Devolve null quando não
// há pacote (instalação sem ele, ou o app rodando em desenvolvimento).
export function readSoftwareHousePackage (dir) {
  let buffer
  try {
    buffer = fs.readFileSync(path.join(dir, PACKAGE_TXT_NAME))
  } catch {
    return null
  }
  const { data, logoName, warnings } = parseSoftwareHouseTxt(decodeText(buffer))
  const { logo = '', warning } = readLogo(dir, logoName)
  if (warning) warnings.push(warning)
  return { softwareHouse: { ...data, logo }, warnings }
}

export function packageDirFor (execPath) {
  return path.join(path.dirname(execPath), PACKAGE_DIR_NAME)
}
