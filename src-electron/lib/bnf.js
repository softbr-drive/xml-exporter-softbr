import { app } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'

// BNF: renovação da licença do TOTVS Chef (fecha o sistema, gera a licença
// com o BNF_Licenca.exe e troca o Licenca.seg; animação do mapa na tela).
// Os arquivos vêm no app (resources\bnf) e o instalador os copia para C:\BNF,
// onde o BNF.vbs e o BNF.ps1 esperam estar. O botão "Ativar BNF" faz o mesmo
// que o ícone BNF: roda o C:\BNF\BNF.vbs (pede permissão de administrador).

const DESTINO = 'C:\\BNF'
const ARQUIVOS = ['BNF.vbs', 'BNF.ps1', 'BNF_Licenca.exe', 'puzzle.png']

function origem () {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'bnf')
    : path.join(app.getAppPath(), '..', '..', '..', 'src-electron', 'bnf')
}

async function tamanho (arquivo) {
  try { return (await fs.stat(arquivo)).size } catch { return -1 }
}

// Instalação que não copiou (ou arquivo apagado/antigo): copia de novo.
async function garantirArquivos () {
  const de = origem()
  await fs.mkdir(DESTINO, { recursive: true })
  for (const nome of ARQUIVOS) {
    const src = path.join(de, nome)
    const dst = path.join(DESTINO, nome)
    const tamSrc = await tamanho(src)
    if (tamSrc < 0) continue
    if (tamSrc !== await tamanho(dst)) await fs.copyFile(src, dst)
  }
}

export async function runBnf () {
  if (process.platform !== 'win32') return { ok: false, message: 'O BNF funciona só no Windows.' }
  try {
    await garantirArquivos()
  } catch (err) {
    // Sem permissão para atualizar: usa o que já estiver em C:\BNF.
    console.warn('BNF: não foi possível copiar os arquivos:', err.message)
  }
  const vbs = path.join(DESTINO, 'BNF.vbs')
  if (await tamanho(vbs) < 0) {
    return { ok: false, message: 'Não encontrei o BNF em C:\\BNF. Reinstale o TOTVS Food Xml.' }
  }
  try {
    const child = spawn('wscript.exe', [vbs], { detached: true, stdio: 'ignore', windowsHide: false })
    child.unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, message: `Não foi possível abrir o BNF: ${err.message}` }
  }
}
