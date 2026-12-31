# @monitor-sefaz/cli

## 0.13.0

### Minor Changes

- d6acc89: Novo comando `uptime`: quanto cada serviço ficou no ar num mês (`--month 2026-12`) ou nos últimos dias (`--days 30`), com a mesma conta do relatório mensal do site e do `/api/v1/uptime`. Sem os dois, é o mês em andamento. Aceita UFs, `--doc` e `--json`. Quando parte do período não foi medida, avisa desde que dia há medida; um período sem medida é dito como tal e não vira 0%. O `DOC_ORDER` passa a ser exportado, e `unreadIn` e `lacksReading` aceitam qualquer lista com `document` e `uf`.

## 0.12.0

### Minor Changes

- 15600ad: Novo comando `agenda`: as paradas anunciadas do SVRS e as próximas datas de homologação e produção das Notas Técnicas, com `--doc`, `--days` e `--json`.

## 0.11.0

### Minor Changes

- bd61c6a: `watch --json` escreve um objeto JSON por linha: a primeira leitura (`type: "reading"`) e cada mudança de estado (`type: "change"`), também na NFS-e Nacional. As mensagens de andamento vão para o stderr, e os códigos de saída não mudam.

## 0.10.0

### Minor Changes

- 0e99f57: Novo comando `incidents` para consultar quedas e instabilidades por UF e documento no terminal, nos últimos 7 dias (ou até 90), com duração, horários de Brasília, saída JSON e aviso quando o arquivo não cobre todo o período.

## 0.9.0

### Minor Changes

- 8ba441e: `watch --doc nfse` vigia a NFS-e Nacional, com as mesmas regras e opções da SEFAZ: sai com `2` quando a Sefin ou o ADN de produção sai do ar ou fica sem leitura, e com `--until-ok` espera os dois voltarem.

## 0.8.0

### Minor Changes

- d0a89e6: `status` e `watch` aceitam vários estados e vários documentos de uma vez: `status SP MG --doc nfe,cte`. Sai um quadro para cada estado e um código de saída só para tudo o que foi pedido. O `--json` tem o mesmo formato, com os serviços de todos.

  Na biblioteca, `scopeOf`, `unreadIn`, `lacksReading`, `watch` e a opção `doc` dos quadros aceitam também uma lista, e `formatStatus` monta os quadros de vários estados. Em `Args`, o retorno de `parseArgs`, `uf` e `doc` viraram as listas `ufs` e `docs`.

## 0.7.0

### Minor Changes

- 06e3ac6: Na contingência, o quadro diz qual SVC atende o estado ("Contingência (SVC-AN)"). A opção nova `--accept-contingency` conta a contingência como no ar, no código de saída e no `watch --until-ok`.
- 39a806e: `status --doc nfse` mostra se a Sefin Nacional e o ADN da NFS-e Nacional estão no ar, com o mesmo código de saída dos outros documentos: `0` no ar, `2` com problema, sem leitura ou leitura velha, `1` erro. Aceita `--json` e `--url`.

### Patch Changes

- a0fd3dd: `status MT --doc cte --doc nfe` agora dá erro (código 1) e diz o que fazer. Antes, o CLI ficava só com o último documento e podia sair com 0 com o primeiro fora do ar. Vale para toda opção com valor.
- 24d6963: Textos mais claros nos avisos ("Fonte oficial com falha", "Saiu da contingência"), nas respostas do MCP, nos READMEs e na documentação do código.

## 0.6.1

### Patch Changes

- ceac899: No `watch` sem `--until-ok`, sai com código `2` assim que a leitura fica velha (mais de 20 minutos ou sem data), informando no stderr que a coleta parou e não se trata de queda confirmada da SEFAZ. Com `--until-ok`, o comportamento continua igual.

## 0.6.0

### Minor Changes

- 52ac644: Atrás de um proxy, a falha de conexão diz o que fazer: o Node só usa `HTTPS_PROXY` com `NODE_USE_ENV_PROXY=1`, no 22.21 ou mais novo da linha 22 e do 24 em diante. O README explica como ligar.

### Patch Changes

- cdb8bb2: O comando sempre termina depois do erro: no Node 22, com um proxy que derruba a conexão, o processo ficava preso. A mensagem de falha também deixa de mostrar um "(0)" quando o proxy recusa o site.
- 17a4888: Aceita nomes de estados e o prefixo SEFAZ- no CLI e avisa quando uma opção exclusiva do watch é usada no status.

## 0.5.0

### Minor Changes

- 7aac0eb: `require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.

## 0.4.0

### Minor Changes

- 3a3b0b5: - `status` e `watch` saem com `2` também quando o BP-e, a NFCom ou a NF3e somem da leitura: hoje todos têm fonte pública, menos a NF3e do MT.
  - `--url` aceita usuário e senha (`https://usuario:senha@endereco`), que vão só no cabeçalho; antes o comando falhava e mostrava a senha no erro.
  - `--interval` vai até 86400 (um dia): acima de uns 24 dias o Node não esperava nada entre as leituras.

### Patch Changes

- b42b494: `--url` sem `http://` ou `https://` (como `localhost:3333`) sai na hora com código 1 e uma mensagem que diz o que falta, no `status` e no `watch`.

## 0.3.0

### Minor Changes

- d8ccac8: O CLI não diz mais "tudo normal" sem ter lido:

  - `status` sai com `2`, e não com `0`, quando nada do que foi pedido teve leitura, quando falta NF-e, NFC-e, CT-e, MDF-e ou DC-e numa UF, ou quando a leitura tem mais de 20 minutos. O que ficou sem leitura aparece no quadro e em `unread` no `--json`.
  - `watch --until-ok` só termina com uma leitura recente e com todos os serviços que já viu. Sem `--until-ok`, o serviço que some da leitura conta como sem dados, e o comando sai com `2`.
  - `--max-wait` espera até o fim do prazo e lê uma última vez. Sem nenhuma leitura no período, sai com `1`; com a coleta parada, com `2`.
  - O quadro mostra a data da leitura, e não só a hora ("atualizado em 15/12/2026 às 13:00"), e avisa quando ela é velha.
  - Cada leitura desiste depois de 15 segundos sem resposta, e a falha de rede diz o código (`ENOTFOUND`, `ECONNREFUSED`).
  - `monitor-sefaz status | head -1` não termina mais com erro `EPIPE`.

  Na biblioteca: `FormatOptions` aceita `doc` e `now`, `fetchStatus` aceita o prazo no terceiro argumento, e são novos `isStale`, `staleNote`, `unreadIn` e `lacksReading`.

## 0.2.0

### Minor Changes

- 7fd3db4: Comando `watch`: lê o status de novo a cada minuto (`--interval`) e sai com 2 quando algum serviço vigiado sai do normal; com `--until-ok`, espera tudo voltar e sai com 0. `--max-wait` dá um prazo. A opção `--doc` (também no `status`) limita a um documento, como `--doc nfe`.

### Patch Changes

- 72d3d9c: README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.

## 0.1.0

### Minor Changes

- 3364446: Novo pacote: consulta o status da SEFAZ no terminal com `npx @monitor-sefaz/cli status MT`. Sem a UF, lista os estados com algum serviço fora do normal. Tem saída em JSON (`--json`) e código de saída 2 quando algo não está operacional, para uso em scripts.
