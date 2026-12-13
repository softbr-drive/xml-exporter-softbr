# Objetivos do projeto

O TOTVS Chef | XML existe para resolver um problema recorrente da contabilidade: reunir os XMLs de NF-e/NFC-e emitidos por uma ou mais filiais, garantir que o lote está completo e íntegro, e entregar um pacote pronto para envio — sem depender de exportação manual nota a nota no ERP.

Para isso, o app:

- Conecta diretamente no(s) SQL Server(s) onde o ERP grava as notas (sem middleware nem exportação intermediária) — **cada conexão cadastrada representa um computador/caixa diferente**, normalmente com séries próprias, e clicar em "Consultar" sempre percorre **todas** as conexões configuradas e concatena o resultado num lugar só. É esse "unir as fontes" que é o objetivo central do app — sem ele, cada caixa ficaria com seu próprio lote separado e a contabilidade teria que juntar manualmente.
- Deixa a consulta SQL configurável, já que o nome das tabelas/colunas varia entre instalações do ERP (a mesma consulta roda em todas as conexões).
- Executa um pipeline de validação e recuperação automática antes da exportação, para reduzir lotes incompletos ou com XML corrompido chegando à contabilidade.
- Exporta o resultado final em `.zip`, com os XMLs na pasta `xml/` (cada arquivo nomeado pela chave de acesso da nota) e o relatório `.xlsx` na pasta `log/`.

## Consulta unificada de múltiplas conexões

`query.run` (em [ipc/query.js](../src-electron/ipc/query.js)) roda a consulta SQL configurada em paralelo contra **todas** as conexões cadastradas (`Promise.allSettled`). Cada linha retornada ganha um campo `conexao` com o nome da conexão de origem (mostrado como coluna na tabela principal), o que ajuda a rastrear de qual caixa veio cada nota quando a numeração ficar misturada entre fontes. Se uma conexão específica falhar (rede fora do ar, credencial errada), as outras continuam normalmente — o erro daquela conexão só vira um aviso, sem travar a consulta das demais; só dá erro de verdade se **todas** falharem ou se nenhuma conexão estiver cadastrada.

Como a detecção de lacunas (etapa 3 abaixo) agrupa por série, esse modelo assume que cada computador/caixa usa séries que não se repetem entre si — é assim que as instalações reais são configuradas, então a consolidação não mistura sequências de fontes diferentes dentro do mesmo grupo.

## Etapas de busca e validação das notas

O pipeline roda em [ValidationChecklist.vue](../src/components/ValidationChecklist.vue) (interface) e [notaValidation.js](../src-electron/lib/notaValidation.js) (lógica), disparado pelo botão "Validar / Auditar" após a consulta ao banco.

1. **Extração do banco de dados** — já realizada pela consulta SQL configurada, rodada contra todas as conexões cadastradas e concatenada; é o ponto de partida do lote (linhas com `numero`, `serie`, `chave`, `status`, `tpEmissao`, `conexao` e o XML em base64, quando disponível).

2. **Validação estrutural e protocolo SEFAZ** — cada XML é parseado (`parseXml`) e classificado:
   - **Normal / Offline**, conforme `tpEmissao`.
   - **Autorizada / Cancelada / Inutilizada**, conforme `status`.
   - **XML corrompido/ausente**: nota sem `xmlContent` ou que falha no parse — é removida da seleção final nesta etapa (mas ainda é rastreada como inconformidade). Notas em contingência ou sem protocolo de autorização **não** são descartadas aqui, só reportadas.

3. **Verificação da sequência numérica** (`detectGroups`) — as notas são agrupadas por série; para cada série, calcula-se o intervalo `[numeroInicial, numeroFinal]` e identificam-se números que deveriam existir mas não vieram na consulta (lacunas).

4. **Busca em cascata nas pastas configuradas** (`buildFolderIndex`) — o app varre recursivamente as pastas de apoio cadastradas em **Configurações → Pastas**, na ordem em que foram configuradas (a primeira pasta a conter o arquivo tem prioridade). A chave de acesso de 44 dígitos (`cUF+AAMM+CNPJ+mod+série+nNF+tpEmis+cNF+cDV`) é praticamente sempre o próprio nome do arquivo (ou está embutida nele), então o índice inteiro é montado só a partir dos **nomes** — nenhum conteúdo é lido nesta fase, o custo é o mesmo pra uma pasta com 100 ou 100 mil arquivos:
   - **Nota com XML corrompido/ausente no banco (etapa 2), inclusive contingência sem protocolo** — a chave já é conhecida (veio da própria linha do banco); o app procura um arquivo cujo **nome seja exatamente** `<chave>.xml`, que é como o export sempre grava.
   - **Lacuna de numeração (etapa 3)** — como a nota nem chegou a existir na consulta, não há chave conhecida pra montar o nome esperado; em vez disso, **CNPJ, série e número são decodificados diretamente da chave embutida no nome de cada arquivo** (posições fixas: CNPJ = dígitos 7–20, série = 21–23, número = 24–32) e comparados com o que falta (fallback para série + número, caso o CNPJ não bata). Se nenhum arquivo tiver a chave no nome (ex.: nota que nem chegou a ser gravada no banco), o app tenta, nessa ordem, mais duas fontes pelo nome do arquivo:
     1. **Lote de envio à SEFAZ** do Plugin Fiscal/DocFiscAll — `serie_<série>_..._numero_<número>_..._env-lot.xml` — carrega o `<NFe>` completo enviado (ao contrário do `ret-lot`, que é só o retorno/protocolo, sem o conteúdo da nota, e por isso é ignorado).
     2. **Faixa inutilizada junto à SEFAZ** — `inutilizacao_serie_<série>_faixa_<nNFIni>_<nNFFin>_..._retorno.xml` (só o `_retorno`, que tem o protocolo `nProt`; o `_envio` é ignorado pelo mesmo motivo do `ret-lot`). Esse é o caso em que o número **nunca existiu como nota** — foi formalmente baixado junto à SEFAZ (ex.: timeout no envio, nota substituída por outra). Sem isso, a lacuna ficaria eternamente como "não recuperado" mesmo estando corretamente documentada; com isso, o número entra na exportação como prova da baixa, e a sequência numérica que a contabilidade cobra fica completa. `parseXml` reconhece o nó `infInut` (em vez de `infNFe`) e monta um item com `tipo: 'inutilizacao'`, `status: 'Inutilizada'`, `tpEmissao: 'Inutilização'`, sem `valor`, e uma `chave` sintética `INUT<Id do protocolo>` (não existe chave de acesso pra evento de inutilização — o `Id` do protocolo SEFAZ garante unicidade do nome do arquivo exportado).

     Essas vias (lote de envio e faixa inutilizada) só são usadas quando a chave não resolve o caso, nunca a substituem.

   Em qualquer uma das recuperações, `buildRecoveredItem` preenche `dataEmissao`, `valor`, `tpEmissao` e `status`: quando a linha já existia no banco (XML corrompido/ausente), esses campos vêm do próprio banco — mais confiáveis; quando é uma lacuna sem linha nenhuma no banco, eles são derivados do XML recuperado (`dhEmi`/`dEmi`, `vNF`, `tpEmis` → "Normal"/"Contingência"). `status` não vem do XML (não há coluna equivalente), então por padrão é tratado como "Autorizada" quando recuperado — a situação real da grande maioria dos casos em que a nota só está ausente do banco por falha de gravação local.

   Cada nota recuperada carrega um `metodoRecuperacao` (nome exato da chave / chave no nome do arquivo / lote de envio à SEFAZ) e aparece listada na interface em **"Notas recuperadas das pastas"**, já aberta por padrão — é esse resgate de notas que, de outro modo, ficariam de fora do lote por falha de gravação local, que justifica a etapa de busca em pastas existir.

   Em ambos os casos, o conteúdo do arquivo só é lido (e o XML parseado) para os poucos arquivos que efetivamente batem com alguma nota que precisa ser recuperada — nunca para descartar candidatos. XMLs recuperados entram no lote com `origem` igual ao nome da pasta onde foram achados. A interface mostra a contagem de arquivos XML encontrados nas pastas e um botão vermelho de "parar" para interromper o processamento (útil principalmente durante a listagem recursiva em pastas muito profundas).

5. **Deduplicação do lote** (`dedupeByChave`) — combina o conjunto original com os XMLs recuperados e mantém apenas uma ocorrência por chave de acesso, priorizando a origem "banco de dados" e, depois, a ordem das pastas configuradas. Duplicatas descartadas ficam registradas (de onde vieram, o que foi mantido).

6. **Separação de inconformidades** — do que sobrou após a deduplicação, só é isolada da lista final (e não entra no `.zip`) a nota cujo XML continua corrompido/ausente, já que não há dado nenhum pra exportar. Notas em **contingência/offline** (`tpEmis` diferente de 1 no XML) seguem normalmente para o pacote final **mesmo sem protocolo de autorização SEFAZ** — para a contabilidade, o que importa é a sequência numérica completa; segurar a nota esperando o protocolo cria um buraco pior do que mandar ela sem protocolo. A inconformidade (quando existe) vira parte do log exportável em CSV, para conferência manual.

7. **Relatório de quebras e pacote final** — para cada série, o relatório mostra CNPJ, número inicial/final, quantidade esperada vs. encontrada e a lista de lacunas que **não** foram recuperadas em nenhuma pasta (essas precisam ser conferidas manualmente no portal TOTVS, com atalho direto na interface). O relatório é exportável em CSV. O que passou por todas as etapas compõe o pacote final disponível para exportação em `.zip`.

## Nomeação dos arquivos exportados

Cada XML exportado (individualmente ou dentro da pasta `xml/` do `.zip`) é nomeado apenas pela **chave de acesso** da nota (`<chave>.xml`), sanitizada para remover caracteres inválidos em nome de arquivo. Ver [fileNameFor em export.js](../src-electron/ipc/export.js).

## Relatório de log em XLSX (padrão SoftBR)

O botão **"Baixar .zip"** na tela principal só fica habilitado depois de rodar **"Validar / Auditar"** sobre a consulta atual (uma nova consulta exige validar de novo). Ele inclui, junto dos XMLs, um `.xlsx` de auditoria (`log/Relatorio_XML.xlsx`, gerado por `buildLogWorkbookBuffer` em [xlsxReport.js](../src-electron/lib/xlsxReport.js)) a partir do mesmo conjunto de notas — o conteúdo do relatório sai das próprias notas, não do resultado da validação. Como os itens não carregam CNPJ, razão social, destinatário ou valores discriminados por padrão, essa etapa reparseia o XML de cada nota (`parseXmlDetalhado`, em [notaValidation.js](../src-electron/lib/notaValidation.js)) para extrair esses campos; o restante (status, tipo de emissão, valor total) vem do item já processado pelo pipeline, por ser mais confiável.

Qualquer escrita de arquivo nesse módulo (`.zip`, `.xlsx`, `.csv`, `.pdf`) passa por `writeFileSafe`, que traduz erros de arquivo travado/sem permissão (`EBUSY`/`EPERM`/`EACCES` — tipicamente o destino aberto no Excel) numa mensagem acionável, em vez de deixar o erro cru do Node subir pelo IPC.

`status` e `tipoEmissao` são normalizados para **CAIXA ALTA** (`toUpperOrEmpty`) antes de qualquer exibição ou agrupamento — o banco pode devolver "Autorizada" com capitalização variável conforme o ERP, enquanto o pipeline gera "AUTORIZADA" pra notas recuperadas de pasta; sem normalizar, viravam grupos diferentes em "Total por status" (mesmo problema de fundo da série "4" vs "004", só que em texto).

Três abas fixas:

- **XMLs** — uma linha por nota, ordenada por Série → Número → CNPJ → Tipo (nessa prioridade — a contabilidade confere visualmente por série/número, e reordenar manualmente por número numa planilha grande trava o Excel de alguns clientes, então o arquivo já sai pronto nessa ordem), com fundo colorido por status (autorizado/cancelado/rejeitado) e rodapé com os totais (quantidade, autorizados, cancelados, soma autorizada, soma geral). Número/série/valores são escritos como célula numérica de verdade (ou em branco de verdade quando ausentes) — nunca texto vazio `''` — porque colunas com tipo misto (número + texto) são causa clássica do Excel travar ou se comportar mal ao ordenar. A coluna **Origem** identifica de onde cada nota veio (nome da conexão/caixa, ou `NF-e (pasta avulsa)` pra nota achada direto numa pasta de NF-e avulsa — ver seção abaixo); a coluna **Observações** complementa com o detalhe (ex.: qual pasta, ou qual método de recuperação da busca em cascata).
- **Quebras** — agrupa por CNPJ + **tipo real do documento** (modelo fiscal: NF-e/NFC-e) + série, não pelo rótulo de exibição, **misturando todas as origens** (banco de dados, pastas de busca e pastas de NF-e avulsas) — é a mesma sequência de numeração real, então a quebra só é detectada corretamente quando todas as fontes entram no mesmo cálculo. Isso importa porque um evento de **inutilização** aparece na aba XMLs com "Tipo Documento = Inutilização" (pra ficar visualmente claro que não é uma venda), mas pro cálculo de quebras ele precisa ser contado dentro da mesma sequência NF-e/NFC-e que baixou — senão o número apareceria simultaneamente "preenchido" (como inutilização) e "faltando" (quebra fantasma). Lista toda faixa CNPJ+tipo+série encontrada, inclusive as sem quebra nenhuma ("Sequência completa"), para auditoria completa.
- **Resumo** — totais lidos/válidos/duplicados, quebras, valores por status, e detalhamento por status/tipo/CNPJ/**origem**.

Datas são formatadas lendo a string ISO (`dhEmi`) literalmente, sem conversão de fuso horário — importa o horário local gravado pelo PDV, não o fuso da máquina que roda o relatório.

## Envio para a contabilidade (botão "Enviar")

O botão **"Enviar"** gera o `.zip` exatamente como **"Baixar .zip"** (uma cópia fica salva na pasta de destino) e em seguida faz o upload para o storage S3 (RustFS) da SoftBR, com barra de progresso na tela. Ver `sendZip` em [export.js](../src-electron/ipc/export.js) e [xmlUpload.js](../src-electron/lib/xmlUpload.js).

- **Pré-requisitos:** a consulta atual precisa ter passado por **"Validar / Auditar"**, e o CNPJ da empresa precisa estar cadastrado no menu **Empresa**. É esse CNPJ (o da empresa licenciada, não o do contador) que identifica o cliente no serviço.
- **Diálogo de envio:** antes de enviar, abre uma tela com o resumo (notas e período), o nome do contador e os emails de destino, pré-preenchidos com o do menu **Contador** e, se cadastrados, os dos menus **Empresa** e **Software House** (que recebem uma cópia). O envio automático mensal usa esses mesmos destinatários. Dá pra editar os emails e adicionar outros; essas alterações valem só para aquele envio. Máximo de 5 destinatários (limite do serviço de email).
- **Reenvio:** depois de um envio com sucesso, o botão vira "Reenviar" e manda o mesmo `.zip` já gerado, sem gerar os arquivos de novo (até rodar "Validar / Auditar" de novo ou fazer uma nova consulta).
- **Fluxo em 2 passos:** `POST https://webhook.softbr.net/webhook/xml-upload-url` com `{ cnpj, filename, contentType: "application/zip" }` devolve uma `uploadUrl` assinada; o arquivo vai nela via `PUT` com o corpo bruto e exatamente os `headers` da resposta (mais o `Content-Length`). Se o `PUT` voltar 403 (URL expirada), pede uma URL nova e tenta mais uma vez.
- **Email com o link de download:** depois do `PUT` com 200, `POST https://webhook.softbr.net/webhook/xml-send-email` com `{ tipo: "xml", cnpj, key, to, empresa: { cnpj, nome, email }, contador: { cnpj, nome, whatsapp, email }, softwareHouse: { cnpj, nome, whatsapp, email, logo: { mimeType, base64 } | null }, arquivo: { nome, quantidadeXml }, periodo: { inicio, fim }, message }` faz o serviço mandar aos destinatários um link de download do `.zip` — o backend decide assunto e corpo a partir desses dados. `cnpj` e `key` são os devolvidos no passo 1 (o `key` precisa começar com `<cnpj>/`) e `message` cita a quantidade de XMLs e o período. Se só o email falhar, o envio do arquivo continua valendo: a tela mostra um aviso em laranja com o motivo, e o histórico registra `emailSent: false`.
- **Email de problemas (sem anexo):** ao fim de cada **"Validar / Auditar"**, se sobrou lacuna não recuperada (NFC-e do banco ou NF-e das pastas avulsas) ou outro problema (conexão que falhou na consulta, pasta de busca inacessível), o app manda sozinho, só para o email da **Software House** (quem dá o suporte), um email com o relatório no corpo, sem `.zip` nem link — mesmo endpoint, com `{ tipo: "problemas", cnpj, to, empresa, contador, softwareHouse, periodo: { inicio, fim }, lacunas: { total, series: [{ tipo: "NFC-e" | "NF-e", conexao, cnpj, serie, numeroInicial, numeroFinal, quantidadeEsperada, quantidadeEncontrada, numeros }] }, problemas: [string], message }`. Validar de novo o mesmo período com o mesmo resultado não repete o email (a assinatura do último enviado fica em `lastProblemsReport`, no `last-export.json`). Ver `sendProblemsReport` em [export.js](../src-electron/ipc/export.js). Falha nesse email não derruba a validação: vira só um aviso na tela.
- **Histórico:** o `key` de cada envio (identificador permanente do arquivo no storage, já que as URLs expiram) fica guardado em `uploadHistory` nas configurações do app, junto com o nome do arquivo, o tamanho, o período e a data do envio.
- **Último envio bem-sucedido:** fica também em `last-export.json` (ao lado do `config.json`, em `%APPDATA%\xml-exporter-softbr`), separado das configurações para sobreviver a um reset delas. Conta como sucesso o arquivo chegar ao storage, mesmo que só o email falhe. A tela principal mostra "Último envio: data hora (período)" ao lado dos botões.
- **Erros:** 400 do webhook mostra a mensagem retornada pelo serviço; 403 no passo 1 indica CNPJ sem licença ativa. Em qualquer falha de envio, o `.zip` continua salvo localmente e a mensagem informa onde.

## Envio mensal automático (menu Contador)

Quando há um envio do mês anterior inteiro, concluído após o fim do período e com e-mail enviado, o agendamento reconhece a entrega no histórico da empresa. Falhas no upload ou no e-mail mantêm as tentativas previstas.

Duas opções no fim da página **Contador**:

- **Abrir o sistema automaticamente:** cria no Windows a tarefa de envio mensal. A programação regular roda nos dias 1 a 3, às 8h, 11h, 14h, 17h e 20h. Para instalações com o envio automático habilitado, um fechamento pendente tem uma tentativa imediata na primeira abertura entre os dias 4 e 20. Em caso de falha, o app tenta nos horários restantes e nos dois dias seguintes, até o dia 20 inclusive. O envio automático exige um lote completo e validado. Após a validação, o operador pode enviar manualmente os XMLs disponíveis mesmo com pendências. Se o e-mail com o link falhar, o app tenta avisar a Software House pelo mesmo serviço de e-mail. A tarefa está disponível na versão instalada. Desativar a opção remove a tarefa. [Agendamento](../src-electron/lib/scheduledTask.js)
- **Enviar sem revisar:** na abertura automática, o app consulta o mês anterior inteiro e roda "Validar / Auditar". Ligada, envia direto para o email do contador; desligada, para aí e espera o usuário revisar e clicar em "Enviar". Ver `runMonthlyAuto` em [IndexPage.vue](../src/pages/IndexPage.vue).
- **Problemas na execução automática:** conexão que falhou, pasta (de busca ou de NF-e avulsa) inacessível ou lacuna de numeração sem XML nas pastas aparecem num aviso vermelho fixo acima dos filtros da tabela, em vez do toast amarelo. Nesse caso o envio automático **não** é feito, mesmo com "Enviar sem revisar" ligada.
- **Execução automática sem problemas:** quando o envio automático sai completo (arquivo e email), uma faixa verde mostra o status e uma contagem regressiva de 120 segundos fecha o app sozinho. Dá pra cancelar o fechamento ou fechar na hora. Se só o email falhar, não fecha: o motivo vai para o aviso vermelho.

## Pastas de NF-e avulsas (como uma conexão na tabela)

Além das "Pastas de busca de XMLs faltantes" (usadas na busca em cascata do pipeline acima), **Configurações → Pastas** tem uma segunda lista, independente: as **pastas de NF-e avulsas**, configuradas via `nfeCopyFolders` no store (ver [store.js](../src-electron/lib/store.js) e [settings.js](../src-electron/ipc/settings.js)). São notas NF-e (modelo 55) de uma fonte que nunca passa pelo banco de dados consultado — não há linha nenhuma pra casar, nem lacuna pra preencher.

`collectNfeFromFolders` ([nfeCopyFolders.js](../src-electron/lib/nfeCopyFolders.js)) varre recursivamente essas pastas e traz apenas os XMLs cuja data de emissão (`dhEmi`/`dEmi`) cai dentro do período (`dataInicial`/`dataFinal`) selecionado na tela principal — sem passar pela busca em cascata, dedupe por lacuna ou qualquer tentativa de casar com linha do banco (o único dedupe que roda é por chave, caso a mesma nota apareça tanto no banco quanto numa dessas pastas, priorizando a do banco). Para evitar abrir arquivo por arquivo numa pasta grande, há um pré-filtro por mês decodificado direto do nome do arquivo (AAMM da chave, ver `decodeAnoMesFromChave`) antes de ler qualquer conteúdo; arquivos cujo nome não contém a chave ainda são abertos (não dá pra descartar sem ler).

Essa varredura roda junto com "Consultar" (`run` em [ipc/query.js](../src-electron/ipc/query.js)): as notas encontradas entram na tabela principal como mais uma conexão, **"Pasta de NF-e avulsa"** (marcadas com `nfeAvulsa: true`), e daí seguem o mesmo caminho das notas do banco — seleção, validação e `.zip`. O `.zip` (`downloadZip` em [export.js](../src-electron/ipc/export.js)) leva só o que está selecionado. Na validação, essas notas ficam fora da verificação de sequência das séries de NFC-e (têm numeração própria, validada abaixo). Uma pasta de NF-e avulsa inacessível vira um erro da consulta, como uma conexão fora do ar.

**Validação de início/fim de numeração** — não é mais uma ação separada em Configurações: `validateNfeFolderSequence` roda automaticamente dentro do mesmo "Validar / Auditar" da tela principal ([ValidationChecklist.vue](../src/components/ValidationChecklist.vue) → `ipc/validation.js`), usando o período já selecionado na consulta (`dataInicial`/`dataFinal`, convertido para os meses que o período toca). O resultado aparece no mesmo "Relatório de sequência" do checklist, junto das séries de NFC-e, com a conexão "Pasta de NF-e avulsa". O botão "Validar / Auditar" também não fica mais desabilitado com zero notas no banco, pelo mesmo motivo do ZIP/Log: o lote do período pode ser só NF-e de pasta avulsa.

## Atualização automática silenciosa

O app verifica atualizações antes de liberar a consulta, a validação e o envio, inclusive nas aberturas pelo Agendador. Uma falha na verificação inicial permite operar com a versão instalada. Depois de identificar uma nova versão, o app exibe o modal de atualização, baixa o pacote e chama `quitAndInstall(true, true)` para instalar e reabrir. Falhas nessa etapa mantêm o app bloqueado com nova tentativa automática. O app guarda a versão necessária e o horário da abertura agendada para poder retomar o fechamento após o reinício, sujeito à janela e ao histórico de envio existentes. Instalações para todos os usuários ainda podem depender do UAC do Windows. [Código do atualizador](../src-electron/ipc/updater.js)

### Assunto do e-mail de entrega

No serviço SoftBR que atende `xml-send-email`, aplique a função abaixo exclusivamente no ramo `tipo === 'xml'` e atribua o resultado ao campo de assunto do provedor. O payload atual já envia `empresa.nome`, `periodo.inicio` e `periodo.fim`. O ramo `tipo === 'problemas'` conserva seu assunto atual.

```js
function assuntoEntregaXml ({ empresa, periodo }) {
  const inicio = periodo.inicio
  const fim = periodo.fim
  const [ano, mes, dia] = inicio.split('-').map(Number)
  const ultimoDia = new Date(Date.UTC(ano, mes, 0)).getUTCDate()
  const competenciaCompleta = dia === 1 && inicio.slice(0, 7) === fim.slice(0, 7) &&
    Number(fim.slice(8, 10)) === ultimoDia
  const formatar = (iso) => iso.split('-').reverse().join('/')
  const referencia = competenciaCompleta
    ? `${inicio.slice(5, 7)}/${inicio.slice(0, 4)}`
    : `${formatar(inicio)} a ${formatar(fim)}`
  const nome = String(empresa?.nome ?? '').replace(/[\r\n]+/g, ' ').trim()
  return [ 'Envio de Xml', nome, referencia ].filter(Boolean).join(' - ')
}
```

Exemplos: `Envio de Xml - Restaurante Exemplo - 11/2026` e `Envio de Xml - Restaurante Exemplo - 10/11/2026 a 18/11/2026`.

## Resiliência a dependência faltando no pacote

Já aconteceu de uma dependência (`exceljs`) ficar de fora do instalador por um descuido de configuração (`src-electron/package.json` é um manifesto **separado** do `package.json` da raiz — é dali que o processo principal do Electron instala suas próprias dependências; ver [`src-electron/package.json`](../src-electron/package.json)) e o app travar ao abrir com "Cannot find module". Duas camadas de proteção contra isso se repetir:

1. **`require()` sob demanda, não no topo do módulo** — `exceljs` ([xlsxReport.js](../src-electron/lib/xlsxReport.js)), `mssql` ([db.js](../src-electron/lib/db.js)) e `archiver` ([export.js](../src-electron/ipc/export.js)) só são exigidos dentro da função que de fato os usa. Um `require()` no topo do módulo roda assim que o arquivo é importado — e esses arquivos são importados em cadeia a partir de `electron-main.js` logo na inicialização, então uma dependência faltando travava o app inteiro ao abrir, não só a funcionalidade específica.
2. **Recuperação via auto-update** ([electron-main.js](../src-electron/electron-main.js)) — o carregamento de `ipc/index.js` (que encadeia import de todo o resto do app) agora é um `import()` dinâmico dentro de `app.whenReady()`, envolto em try/catch (um `import` estático que falha trava o processo antes de qualquer código nosso rodar, impossível de capturar). Se isso falhar — ou qualquer outra exceção não tratada escapar antes de uma janela existir —, `attemptRecoveryViaUpdate` busca e instala uma atualização via `electron-updater` direto (sem depender do nosso `ipc/updater.js`, que também pode estar na cadeia quebrada) antes de desistir com uma mensagem de erro clara, em vez de deixar só o diálogo nativo de crash do Electron.
