import fs from 'node:fs'
import http from 'node:http'
import https from 'node:https'

// Envio do .zip pro storage S3 (RustFS) da SoftBR:
// 1) o webhook devolve uma URL de upload assinada pro CNPJ da empresa;
// 2) o arquivo vai direto (PUT, corpo bruto) pra essa URL;
// 3) outro webhook manda por email um link de download do arquivo enviado.
const UPLOAD_URL_ENDPOINT = 'https://webhook.softbr.net/webhook/xml-upload-url'
const SEND_EMAIL_ENDPOINT = 'https://webhook.softbr.net/webhook/xml-send-email'
// Limite do serviço de email por envio.
const MAX_EMAIL_RECIPIENTS = 5
const CONTENT_TYPE = 'application/zip'

// Limites de tempo. Sem eles, uma internet que "cai sem cair" (conexão
// aberta, mas sem tráfego) deixava o envio esperando pra sempre — e no
// envio mensal automático não tem ninguém olhando a tela pra fechar o app.
const REQUEST_TIMEOUT_MS = 30_000
const EMAIL_TIMEOUT_MS = 15_000
// No PUT o arquivo pode ser grande e a internet lenta: em vez de um limite
// total, o envio só é abortado se ficar esse tempo sem trafegar nada.
const PUT_IDLE_TIMEOUT_MS = 120_000

// Novas tentativas em falhas passageiras (internet oscilando, servidor
// reiniciando). Espera antes da 2ª e da 3ª tentativa.
const RETRY_DELAYS_MS = [5_000, 20_000]
const MAX_ATTEMPTS = RETRY_DELAYS_MS.length + 1
const RETRYABLE_HTTP = new Set([408, 429, 500, 502, 503, 504])

export class UploadError extends Error {
  constructor (message, { retryable = false } = {}) {
    super(message)
    this.retryable = retryable
  }
}

let sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
// Só pros testes não esperarem os intervalos reais.
export function _setSleepForTests (fn) { sleep = fn }

// Roda `fn` até MAX_ATTEMPTS vezes enquanto o erro for UploadError marcado
// como `retryable`. `onRetry(attempt, max, error)` avisa a tela antes de
// cada nova tentativa.
async function withRetry (fn, onRetry = () => {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt)
    } catch (err) {
      if (!(err instanceof UploadError) || !err.retryable || attempt >= MAX_ATTEMPTS) throw err
      onRetry(attempt + 1, MAX_ATTEMPTS, err)
      await sleep(RETRY_DELAYS_MS[attempt - 1])
    }
  }
}

async function requestUploadUrl (cnpj, filename) {
  let res
  try {
    res = await fetch(UPLOAD_URL_ENDPOINT, {
      method: 'POST',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cnpj, filename, contentType: CONTENT_TYPE })
    })
  } catch {
    // Pedir a URL não tem efeito colateral: sempre pode tentar de novo.
    throw new UploadError('Não foi possível conectar ao serviço de envio. Verifique a conexão com a internet.', { retryable: true })
  }

  const body = await res.json().catch(() => ({}))
  if (res.status === 403) {
    throw new UploadError('O CNPJ da empresa não tem licença ativa para envio.')
  }
  if (!res.ok || !body.ok || !body.uploadUrl) {
    throw new UploadError(body.error ?? `Falha ao obter a URL de envio (HTTP ${res.status}).`, {
      retryable: RETRYABLE_HTTP.has(res.status)
    })
  }
  return body
}

// PUT com o arquivo em stream; `onProgress(sent, total)` a cada ~1%. A URL
// vai exatamente como veio (a assinatura está nela) e os headers são os da
// resposta do passo 1 — só o Content-Length é somado, porque o S3 não aceita
// upload assinado em chunked encoding.
function putFile (uploadUrl, headers, filePath, size, onProgress) {
  return new Promise((resolve, reject) => {
    const client = uploadUrl.startsWith('http:') ? http : https
    const req = client.request(uploadUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Length': size }
    }, (res) => {
      res.resume()
      res.on('end', () => resolve(res.statusCode))
      res.on('error', reject)
    })
    req.setTimeout(PUT_IDLE_TIMEOUT_MS, () => {
      req.destroy(new Error('Tempo esgotado sem tráfego no envio.'))
    })
    req.on('error', reject)

    let sent = 0
    let lastPercent = -1
    const stream = fs.createReadStream(filePath)
    stream.on('data', (chunk) => {
      sent += chunk.length
      const percent = Math.floor((sent / size) * 100)
      if (percent !== lastPercent) {
        lastPercent = percent
        onProgress(sent, size)
      }
    })
    stream.on('error', (err) => {
      req.destroy(err)
      reject(err)
    })
    stream.pipe(req)
  })
}

// Retorna o `key` do arquivo no storage — é ele que identifica o envio de
// forma permanente (as URLs expiram). Cada tentativa pede uma URL nova, então
// tanto a URL que expirou no meio (403 no PUT) quanto a conexão que caiu ou
// travou são resolvidas tentando de novo, até MAX_ATTEMPTS vezes.
// `onRetry(attempt, max)` avisa a tela antes de cada nova tentativa.
export async function uploadZip ({ cnpj, filePath, filename, onProgress = () => {}, onRetry = () => {} }) {
  const { size } = await fs.promises.stat(filePath)

  return withRetry(async () => {
    const target = await requestUploadUrl(cnpj, filename)
    let status
    try {
      status = await putFile(target.uploadUrl, target.headers ?? { 'Content-Type': CONTENT_TYPE }, filePath, size, onProgress)
    } catch {
      throw new UploadError('A conexão caiu durante o envio do arquivo. Tente novamente.', { retryable: true })
    }

    // `cnpj` normalizado pelo serviço: é o que o `key` usa como prefixo, e
    // o passo 3 exige os dois batendo.
    if (status === 200) return { key: target.key, cnpj: target.cnpj, size }
    throw new UploadError(`O storage recusou o arquivo (HTTP ${status}).`, {
      retryable: status === 403 || RETRYABLE_HTTP.has(status)
    })
  }, onRetry)
}

// Passo 3: só depois do PUT com 200 (o serviço confere se o arquivo existe).
// O link no email expira no padrão do serviço (7 dias).
export function sendDownloadEmail ({ cnpj, key, to, empresa, contador, softwareHouse, arquivo, periodo, message, onRetry }) {
  // `assuntoPrefixo`: o assunto é montado pelo serviço de email (webhook
  // xml-send-email); ele deve pôr este texto no início do assunto padrão.
  return postEmail({ tipo: 'xml', assuntoPrefixo: 'Envio de Xml - ', cnpj, key, to, empresa, contador, softwareHouse, arquivo, periodo, message }, onRetry)
}

// Validação com lacunas não recuperadas ou outros problemas: email sem anexo
// nem link, só com o relatório no corpo.
export function sendProblemsEmail ({ cnpj, to, empresa, contador, softwareHouse, periodo, lacunas, problemas, message, onRetry }) {
  return postEmail({ tipo: 'problemas', cnpj, to, empresa, contador, softwareHouse, periodo, lacunas, problemas, message }, onRetry)
}

// Erros em que o pedido com certeza NÃO chegou ao servidor (endereço não
// resolvido, conexão recusada): só nesses o email é tentado de novo. Se a
// conexão caiu ou estourou o tempo depois de enviado, o servidor pode ter
// mandado o email mesmo assim — tentar de novo mandaria em dobro pro contador.
const NOT_DELIVERED_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT', 'ENETUNREACH', 'EHOSTUNREACH'])

// Os dois emails vão pro mesmo endpoint; o `tipo` diz ao backend qual modelo usar.
function postEmail ({ to, message, ...payload }, onRetry) {
  return withRetry(async () => {
    let res
    try {
      res = await fetch(SEND_EMAIL_ENDPOINT, {
        method: 'POST',
        signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          to: to.slice(0, MAX_EMAIL_RECIPIENTS),
          ...(message ? { message: message.slice(0, 1000) } : {})
        })
      })
    } catch (err) {
      throw new UploadError('Não foi possível conectar ao serviço de email.', {
        retryable: NOT_DELIVERED_CODES.has(err?.cause?.code)
      })
    }

    const body = await res.json().catch(() => ({}))
    if (res.status === 403) {
      throw new UploadError('O CNPJ da empresa não tem licença ativa para envio por email.')
    }
    if (!res.ok || !body.ok) {
      // 502/503/504 vêm do proxy antes de chegar ao serviço de email.
      throw new UploadError(body.error ?? `Falha ao enviar o email (HTTP ${res.status}).`, {
        retryable: [502, 503, 504].includes(res.status)
      })
    }
    return body
  }, onRetry)
}
