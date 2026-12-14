# TOTVS Food Xml

Exportador de XML de notas fiscais (NF-e/NFC-e) para a contabilidade. App desktop em Electron + Quasar/Vue que conecta em bancos SQL Server na rede local, roda uma consulta configurável e exporta os XMLs selecionados em .zip.

## Instalar dependências

```bash
npm install
```

## Rodar em modo desenvolvimento (janela Electron real)

```bash
npm run dev
```

Isso abre a janela do app com hot-reload. **Precisa ser rodado num terminal normal (fora de sandboxes de agente/CI)**, já que abre uma janela gráfica de verdade.

## Build de produção (empacotado, sem publicar)

```bash
npx quasar build -m electron
```

## Publicar uma nova versão (auto-update)

1. Suba a `version` em `package.json` (ex: `0.1.2`).
2. `git tag vX.Y.Z && git push origin main --tags` (ou só a tag nova).
3. O workflow em `.github/workflows/release.yml` builda no Windows e publica a release automaticamente.

Para publicar manualmente (sem CI), rode `GH_TOKEN=xxxx npx quasar build -m electron` numa branch/commit com a tag correspondente já criada — **não passe `--publish=always` na linha de comando**: isso faz o Quasar sobrescrever a config de publish do `quasar.config.js` (que define `releaseType: 'release'`) e colide com a publicação implícita que o próprio `electron-builder` já dispara ao detectar uma tag com `GH_TOKEN` presente, causando erro 422 de release duplicada.

## Configuração inicial

1. Na primeira abertura (ou enquanto estiverem vazias), o app começa pelas telas **Empresa** (CNPJ da empresa licenciada), **Software House** (CNPJ, nome, telefone/WhatsApp, email e logo de quem fornece o sistema) e **Contador** (nome e email de quem recebe os XMLs), nessa ordem. Depois de salvar as três, segue para a tela principal. Instalações que já tinham o Contador preenchido antes da tela Software House existir não são barradas por ela (senão o envio mensal automático parava ali); nesses casos ela é preenchida pelo menu.
2. Vá em **Configurações → Conexões** e cadastre a conexão com o SQL Server da(s) filial(is).
3. Em **Configurações → Conexões**, abaixo da lista de conexões, ajuste o SQL padrão caso os nomes de tabela/coluna do seu banco sejam diferentes (precisa manter os parâmetros `@dataInicial` e `@dataFinal`).
4. Em **Configurações → Pastas**, escolha a pasta onde os .zip/XML serão salvos.
5. Na tela principal, escolha o período (ou use "Mês atual"/"Mês anterior"), clique em **Consultar**, depois em **Validar / Auditar** e por fim em **Baixar .zip** ou **Enviar**.

## Multiempresa

Uma instalação pode atender várias empresas (CNPJs). Cada empresa tem as próprias conexões (caixas), SQL, pastas, contador, acervo diário, histórico de envios e envio mensal; a Software House e as opções gerais do app são comuns.

- Com mais de uma empresa, o app abre em **"Em qual empresa deseja entrar?"**; para trocar, clique no nome da empresa no cabeçalho (ou menu **Empresas**).
- **Nova empresa** começa pela configuração inicial: Conexões → (CNPJ e razão social lidos dos XMLs) → Contador (dá para copiar o de outra empresa).
- Ao cadastrar um caixa cujos XMLs são de **outro CNPJ**, o app oferece criar a empresa e levar a conexão para ela.
- Cópia diária e envio mensal rodam para **todas** as empresas, uma por vez, sem misturar dados (`withProfile` em `lib/store.js`). Com o app aberto em uma empresa, as outras com envio pendente aparecem num aviso com botão.
- Excluir uma empresa pede o login do suporte. Instalações anteriores viram automaticamente a 1ª empresa.
- Implementação: as chaves por empresa ficam em `profiles.<id>.*` (config.json e last-export.json); o `store` exportado entrega a chave da empresa ativa ou a de `withProfile(id, fn)`.

## Pacote da Software House (revendas)

O mesmo instalador serve para todas as Software Houses. Para que a instalação já venha com os dados e a logo da revenda (e não os da Softbr), monte uma pasta assim e entregue ao cliente (se for .zip, ele precisa **extrair a pasta antes** de abrir o instalador):

```
TOTVS-Food-Xml-Setup-X.Y.Z.exe
software-house.txt      (modelo em docs/pacote-software-house/)
logo.png                (ou .jpg/.jpeg/.webp/.svg, até 512 KB; recomendado 400 x 100 px)
```

Regras:
- O instalador copia o txt e a logo para `<pasta de instalação>\software-house\`; na primeira abertura o app preenche a tela **Software House** com eles.
- Sem o txt, valem os dados da Softbr, como antes.
- Cadastro já preenchido não é trocado por pacote de **outra** Software House. Um pacote com o **mesmo CNPJ** atualiza os dados (é assim que a revenda corrige email/WhatsApp/logo).
- Depois de preenchido o CNPJ, a tela Software House fica só leitura para o cliente.
- Campo inválido no txt (CNPJ com dígito errado, email malformado, logo grande) é descartado e aparece um aviso na tela Software House para completar.
- Logo: largura de 100 a 1000 px, altura de 40 a 500 px, largura até 6x a altura, até 512 KB (SVG só o limite em KB). No cabeçalho ela aparece com 32 px de altura.
- Atualizações automáticas não mexem nesses dados.

## Pendências conhecidas

- Validar o SQL padrão contra uma conexão real (nomes de tabela/coluna já foram confirmados para o schema `nfce_notaeletronica` / `nfce_notaeletronica_content`, mas vale testar contra o banco de produção).
- Decidir sobre certificado de assinatura de código (Authenticode) para evitar avisos do SmartScreen nas atualizações automáticas.
