# @monitor-sefaz/notifier

## 0.12.0

### Minor Changes

- 28d5740: Dois tipos novos de aviso para as paradas que o Portal DF-e do SVRS anuncia: `MAINTENANCE_ANNOUNCED`, para a parada nova, e `MAINTENANCE_CHANGED`, para a que mudou de dia ou de horário (`payload.change` `rescheduled`, com o horário antigo em `payload.previous`) ou saiu da agenda do portal (`cancelled`). Os canais mostram os documentos, o dia, o horário em Brasília e o link do aviso. O `NOTIFY_DOCUMENTS` vale para eles pela lista `payload.documents`, e o `pendingToRetry` guarda o aviso não entregue por até 3 dias, descartando o da parada que já passou.
- 94bdd46: Novo evento `TECHNICAL_NOTE_REMINDER`: o lembrete de que faltam poucos dias para a data de homologação ou de produção de uma Nota Técnica. O contracts passa a trazer a leitura dessas datas, que antes ficava só no site: `agendaNotes`, `noteEntries`, `rolloutDate`, `rolloutDates`, `exactRolloutDate`, `compareAgendaEntries`, `agendaDocumentLabel`, `AGENDA_KIND_LABEL`, `MONTH_NAMES` e `MONTH_ABBREVIATIONS`, também na entrada `lite`. O notifier escreve o lembrete em todos os canais ("NF-e e NFC-e, NT 2026.011 v1.10 entra em produção em 11/01/2027 (daqui a 7 dias)"), com o link da NT e uma linha a mais quando um aviso do portal mexe nas datas dela; o `pendingToRetry` só tenta de novo o lembrete no mesmo dia de Brasília. Quem filtra com `NOTIFY_EVENTS` recebe o lembrete só se incluir o tipo novo.

### Patch Changes

- Updated dependencies [28d5740]
- Updated dependencies [94bdd46]
  - @monitor-sefaz/contracts@0.33.0

## 0.11.9

### Patch Changes

- Updated dependencies [9e6f1cb]
  - @monitor-sefaz/contracts@0.32.0

## 0.11.8

### Patch Changes

- 3004487: O catalog exporta `DOC_LABEL`, a sigla de exibição de cada documento (`DOC_LABEL.NFe` é "NF-e"). O contracts e o notifier passam a usar essa tabela, sem mudar nenhum texto.
- Updated dependencies [3004487]
  - @monitor-sefaz/catalog@0.9.0
  - @monitor-sefaz/contracts@0.31.1

## 0.11.7

### Patch Changes

- Updated dependencies [07e2e7a]
  - @monitor-sefaz/contracts@0.31.0

## 0.11.6

### Patch Changes

- Updated dependencies [1df5126]
  - @monitor-sefaz/contracts@0.30.1

## 0.11.5

### Patch Changes

- Updated dependencies [1e3a8e3]
  - @monitor-sefaz/contracts@0.30.0

## 0.11.4

### Patch Changes

- Updated dependencies [12a4e3a]
  - @monitor-sefaz/contracts@0.29.0

## 0.11.3

### Patch Changes

- Updated dependencies [ff0fa9b]
  - @monitor-sefaz/contracts@0.28.2

## 0.11.2

### Patch Changes

- Updated dependencies [a30e76f]
  - @monitor-sefaz/contracts@0.28.1

## 0.11.1

### Patch Changes

- Updated dependencies [08107d3]
  - @monitor-sefaz/contracts@0.28.0

## 0.11.0

### Minor Changes

- bf241dc: Novo evento `BRAZIL_PROBE_RECOVERED`: a medida de latência feita de São Paulo voltou depois de um `BRAZIL_PROBE_STALE`. Ele traz o tempo em que ela não chegou, e vai aos mesmos canais.
- dc9523e: Evento novo, `COLLECTION_RECOVERED`: a coleta voltou depois de parar. `payload.minutes` traz quanto tempo ela ficou parada e `payload.lastCollectionAt`, a última rodada antes disso.
- af03aa0: O resumo diário (`DAILY_DIGEST`) diz quais serviços estão fora do ar ou instáveis, por documento e autorizador, como nos avisos de queda. Com muitos, traz os primeiros e conta o resto. O percentual sai com vírgula. O `buildDigestEvent` aceita os serviços da leitura num quinto argumento, opcional, e sem ele o resumo sai só com os números.
- 0f8cd9b: Os avisos do Telegram, do Google Chat e do ntfy terminam com a hora da ocorrência ("23/12, 14:05 (Brasília)"), como os do Discord, do Slack e do Teams. Um aviso tentado de novo chega até 1 hora depois, e sem ela parecia uma queda de agora.

### Patch Changes

- fed3505: Os avisos de coleta parada, de medida de São Paulo parada e da volta da NFS-e dizem a duração em dias, horas e minutos ("3 dias", "26 h 15 min", "40 min"). Antes, uma parada longa saía como "há 4350 min".
- 78499e3: O aviso que chega atrasado sai em mensagem própria, com a hora dele, em vez de entrar na de outra rodada. A volta e a saída da contingência atrasadas não são mais reescritas com o estado de agora, o que repetia o aviso novo.
- 57c8a3e: O endereço errado de um canal (sem o `https://`, entre aspas, só com espaços, ou o do ntfy sem o tópico) e o `NOTIFY_TELEGRAM_CHAT_ID` só com espaços aparecem em `warnings` ao iniciar, sem mostrar o valor. Antes, o erro só era descoberto no primeiro aviso perdido.
- 8c02932: No Discord, no Teams e no Google Chat, um título de publicação com marcação de link sai como texto, e não como link.
- 24d6963: Textos mais claros nos avisos ("Fonte oficial com falha", "Saiu da contingência"), nas respostas do MCP, nos READMEs e na documentação do código.
- Updated dependencies [bf241dc]
- Updated dependencies [dc9523e]
- Updated dependencies [d5c32b4]
- Updated dependencies [24d6963]
- Updated dependencies [ef91151]
  - @monitor-sefaz/contracts@0.27.0
  - @monitor-sefaz/catalog@0.8.1

## 0.10.1

### Patch Changes

- 8052c4a: O aviso de um serviço que voltou só pela contingência diz isso, em laranja, em vez de "voltou ao normal". O tipo do evento continua `SERVICE_RECOVERED`.
- 6d0409d: Aumenta o prazo de nova tentativa de avisos pendentes de `TECHNICAL_NOTE` e `OFFICIAL_PUBLICATION` para 3 dias em `pendingToRetry`, mantendo os demais eventos em 1 hora. Exporta `PENDING_PUBLICATION_MAX_AGE_MS`.

## 0.10.0

### Minor Changes

- acd647c: O `Notifier` ganha o `deliveriesFor(events)`, que diz o que vai sair e para quais canais, e o `notify` aceita uma função chamada a cada mensagem entregue. Com os dois, quem usa o pacote guarda os avisos antes do envio e não os perde se o processo reiniciar no meio.

### Patch Changes

- Updated dependencies [cfa7847]
- Updated dependencies [cfa7847]
- Updated dependencies [06f343e]
- Updated dependencies [cfa7847]
  - @monitor-sefaz/contracts@0.26.0

## 0.9.0

### Minor Changes

- 7aac0eb: `require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.

### Patch Changes

- Updated dependencies [7aac0eb]
  - @monitor-sefaz/catalog@0.8.0
  - @monitor-sefaz/contracts@0.25.0

## 0.8.0

### Minor Changes

- b42b494: `NOTIFY_UFS` e `NOTIFY_DOCUMENTS` filtram os avisos de um serviço (queda, volta e contingência) por estado e documento; um valor que não existe gera um aviso de configuração. O aviso de Nota Técnica e o de publicação oficial levam o link do documento em todos os canais de texto, e no ntfy tocar nele abre a página. No Slack, `&`, `<` e `>` do texto passam a ser escapados.
- b42b494: Um canal que redireciona (HTTP 301, 302, 303, 307 ou 308) conta como falha, com uma mensagem que manda configurar o endereço final. Antes o `fetch` seguia o redirecionamento com um GET sem corpo, e o aviso perdido contava como enviado. O Google Apps Script, que redireciona depois de processar, segue contando como entregue. Um `FetchLike` próprio passa a receber `redirect: 'manual'` nas opções.

  O aviso de um serviço só sai em português ("NF-e fora do ar em SP"), como os agrupados, e o de quem sai da contingência já fora do ar ou lento deixa de ser verde. `NOTIFY_DIGEST_HOUR` inválida, ou com um `NOTIFY_EVENTS` sem `DAILY_DIGEST`, gera um aviso de configuração.

- b42b494: O aviso que um canal não recebeu pode ser tentado de novo na rodada seguinte, só nele: o `notify` devolve `undelivered` (o evento e os nomes dos canais) e aceita essa lista como segundo argumento, dentro do mesmo teto de tempo. O `pendingToRetry` descarta o que já não vale ou passou de 1 hora.

### Patch Changes

- f2d1910: O título do aviso `OFFICIAL_PUBLICATION` passa de "Nova publicação no Portal da NF-e" para "Nova publicação oficial": ele também leva atos publicados no portal do CT-e e as mudanças da tabela cClassTrib, do portal do SVRS.
- Updated dependencies [7b9409c]
- Updated dependencies [f2d1910]
- Updated dependencies [6629d2b]
- Updated dependencies [1571371]
- Updated dependencies [95531a0]
- Updated dependencies [8dcbba8]
  - @monitor-sefaz/contracts@0.24.0

## 0.7.0

### Minor Changes

- 4d9f12b: Configuração errada e falha de entrega deixam de passar caladas. `NOTIFY_EVENTS` aceita os tipos em qualquer caixa, e `warnings` (em `Notifier` e no retorno de `parseNotifierConfig`) lista os tipos desconhecidos e as variáveis pela metade, como o token do Telegram sem o chat. O `notify` devolve também `failures`, com o canal, o motivo e o código HTTP, e `describeFailures` os põe em linhas para o log. Os erros dos canais agora são `DeliveryError`, sem a URL do webhook nem o token, que o erro cru do `fetch` trazia.
- 4d9f12b: Uma queda grande não perde mais avisos no limite de taxa do canal. As mudanças da mesma rodada saem juntas, por tipo, documento e autorizador ("SVRS: NF-e fora do ar em AC, AL"), divididas quando passam do tamanho que o canal aceita. Cada canal tem uma fila que respeita o `Retry-After` de um HTTP 429, com teto de 30 s por `notify` (`maxTotalMs` muda). O webhook genérico segue com um evento por envio, agora com o autorizador em `payload.authorizer` e no máximo quatro envios ao mesmo tempo. `sent` e `failed` continuam contando eventos. Quem tem um canal próprio pode juntar eventos com o método opcional `messages`; sem ele, recebe um `send` por evento, até quatro ao mesmo tempo. O texto maior que o limite do canal passa a ser cortado com reticências.
- 4d9f12b: Lentidão e falha de leitura deixam de sair como "🔴 Serviço fora do ar". O `SERVICE_DOWN` com `currentState: 'SLOWDOWN'` agora tem o título "🟡 Serviço instável" (e prioridade normal no ntfy), a passagem de lento para fora do ar gera um `SERVICE_DOWN` próprio, que antes se perdia, e a falha de leitura (`ERROR`) não gera mais queda, volta nem saída de contingência. Quem recebe os eventos crus pelo webhook deixa de receber `SERVICE_DOWN` com `currentState: 'ERROR'`. Exporta `labelForEvent`, que dá o título e a cor de um evento.
- 5f19a20: Canal novo: ntfy, para receber os avisos como notificação push no celular, sem conta. Liga com `NOTIFY_NTFY_URL` (`https://ntfy.sh/meu-topico` ou um servidor próprio) e, em tópico protegido, `NOTIFY_NTFY_TOKEN`. A queda vai com prioridade alta. Exporta `NtfyChannel` e `toNtfyPayload`.
- 98b1821: Evento novo, `SOURCE_RECOVERED`: a fonte oficial que tinha virado `SOURCE_DEGRADED` voltou a cobrir o esperado. Vale em `NOTIFY_EVENTS` e tem texto em todos os canais.

### Patch Changes

- 4d9f12b: O Telegram deixa de recusar (HTTP 400) o aviso com `_`, `*` ou `[` no texto, como a Nota Técnica "NT2023.002_v1.02". A mensagem agora vai em HTML, com `&`, `<` e `>` escapados: `toTelegramPayload` devolve `parse_mode: 'HTML'`.
- fac1211: O resumo separa os serviços sem leitura. `failing` agora conta só o que está fora do ar ou instável, `unread` diz quantos ficaram sem leitura porque a fonte do monitor não respondeu, e `availability` é a porcentagem entre os serviços lidos. Antes, uma fonte fora do ar aparecia como queda da SEFAZ. O `contracts` exporta `summarizeServices` e `isFailing`, o `StatusReport` do `core` faz a mesma conta e o resumo diário do `notifier` mostra os serviços sem leitura.
- Updated dependencies [d8ccac8]
- Updated dependencies [98b1821]
- Updated dependencies [fac1211]
  - @monitor-sefaz/contracts@0.23.0

## 0.6.0

### Minor Changes

- b0f5f65: Exporta a regra do resumo diário: `buildDigestEvent` decide se o `DAILY_DIGEST` deve sair e monta o evento, `parseDigestHour` lê `NOTIFY_DIGEST_HOUR` e `utcDate` dá o dia do último envio.

## 0.5.3

### Patch Changes

- Updated dependencies [1c32d1c]
  - @monitor-sefaz/contracts@0.22.0

## 0.5.2

### Patch Changes

- Updated dependencies [3a234c4]
- Updated dependencies [3a234c4]
- Updated dependencies [3a234c4]
- Updated dependencies [4d7d6be]
- Updated dependencies [4d7d6be]
  - @monitor-sefaz/contracts@0.21.0

## 0.5.1

### Patch Changes

- Updated dependencies [ba6e803]
- Updated dependencies [33825ec]
  - @monitor-sefaz/contracts@0.20.0

## 0.5.0

### Minor Changes

- af54724: Mensagens para os eventos `NFSE_DOWN` e `NFSE_RECOVERED` da NFS-e Nacional em todos os canais: qual API caiu, desde quando (horário de Brasília) e o motivo, e na volta quanto tempo durou.

### Patch Changes

- Updated dependencies [af54724]
  - @monitor-sefaz/contracts@0.19.0

## 0.4.1

### Patch Changes

- Updated dependencies [daf4681]
- Updated dependencies [99e8e8f]
- Updated dependencies [caf207e]
  - @monitor-sefaz/contracts@0.18.0

## 0.4.0

### Minor Changes

- 07180c0: Webhook genérico assinado: com `NOTIFY_WEBHOOK_SECRET`, cada envio leva os headers `X-Monitor-Sefaz-Timestamp` e `X-Monitor-Sefaz-Signature` (HMAC-SHA256 de `timestamp.corpo`). Novas funções `verifyWebhookSignature` e `signWebhookBody` para quem recebe.
- d2e0000: Evento novo `OFFICIAL_PUBLICATION`: um Ajuste SINIEF ou Informe Técnico novo no Portal da NF-e. O payload traz `category` (`legislation` ou `technical-report`), `title`, `link`, `documents` e `publishedAt`, e todos os canais o descrevem como `[Ajuste SINIEF · NF-e, NFC-e] Ajuste SINIEF 12/2026`.
- a92f95a: Dois canais novos: Microsoft Teams (`NOTIFY_TEAMS_WEBHOOK_URL`, webhook de um fluxo do Workflows, com um Adaptive Card por evento) e Google Chat (`NOTIFY_GOOGLE_CHAT_WEBHOOK_URL`, webhook do espaço). Os formatadores `toTeamsPayload` e `toGoogleChatPayload` e as classes `TeamsChannel` e `GoogleChatChannel` também ficam exportados.

### Patch Changes

- 72d3d9c: README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.
- 33f55c9: Valores ausentes passam a sair como "n/d" no lugar do travessão: o `xMotivo` vazio na consulta SOAP
  do core e os campos sem número no resumo do notificador.
- Updated dependencies [d2e0000]
- Updated dependencies [72d3d9c]
- Updated dependencies [9f81750]
- Updated dependencies [7fb641e]
  - @monitor-sefaz/contracts@0.17.0

## 0.3.4

### Patch Changes

- Updated dependencies [b42f55a]
  - @monitor-sefaz/contracts@0.16.0

## 0.3.3

### Patch Changes

- Updated dependencies [3f8d11f]
  - @monitor-sefaz/contracts@0.15.0

## 0.3.2

### Patch Changes

- Updated dependencies [7452827]
- Updated dependencies [f93702c]
  - @monitor-sefaz/contracts@0.14.0

## 0.3.1

### Patch Changes

- Updated dependencies [f91a585]
- Updated dependencies [31b2a24]
  - @monitor-sefaz/contracts@0.13.0

## 0.3.0

### Minor Changes

- 218a07f: Novo evento `BRAZIL_PROBE_STALE` (a medida de latência feita de São Paulo parou de chegar), com título e descrição nos canais do notifier, e `brazilProbeAlertedAt` no estado do notifier para não repetir o aviso a cada coleta.

### Patch Changes

- Updated dependencies [218a07f]
  - @monitor-sefaz/contracts@0.12.0

## 0.2.4

### Patch Changes

- Updated dependencies [8a8b7d4]
- Updated dependencies [bf4fc49]
  - @monitor-sefaz/contracts@0.11.0

## 0.2.3

### Patch Changes

- Updated dependencies [0720f90]
- Updated dependencies [0e67e53]
  - @monitor-sefaz/contracts@0.10.0

## 0.2.2

### Patch Changes

- Updated dependencies [9ce0b3d]
  - @monitor-sefaz/contracts@0.9.0

## 0.2.1

### Patch Changes

- Updated dependencies [bc7f7a8]
  - @monitor-sefaz/contracts@0.8.0

## 0.2.0

### Minor Changes

- ae3d4d4: Novo tipo de evento `COLLECTION_STALE` ("Coleta parada"), emitido quando o monitor fica tempo demais sem uma coleta nova. O notifier formata o aviso com há quantos minutos chegou a última rodada.

### Patch Changes

- Updated dependencies [ae3d4d4]
  - @monitor-sefaz/contracts@0.7.0

## 0.1.8

### Patch Changes

- Updated dependencies [6a3428e]
  - @monitor-sefaz/contracts@0.6.0

## 0.1.7

### Patch Changes

- Updated dependencies [0c174fb]
  - @monitor-sefaz/contracts@0.5.0

## 0.1.6

### Patch Changes

- Updated dependencies [056de23]
  - @monitor-sefaz/contracts@0.4.0

## 0.1.5

### Patch Changes

- 84167a2: As Notas Técnicas passam a vir de todos os documentos do monitor, cada uma com o documento a que se refere: NF-e/NFC-e, NF3e e NFCom do portal da NF-e; CT-e e BP-e do portal do CT-e; MDF-e e DC-e do portal DF-e do SVRS.

  - `core`: `TechnicalNote` ganha `document` e `publishedAt`. O `TechnicalNotesProvider` lê as listas de `TECHNICAL_NOTES_SOURCES` em paralelo (uma que falha não derruba as outras) e ganha `fetchWithDiagnostics`. Novos: `parseSvrsTechnicalNotes`, `publishedAtFromTitle`, `ctePortalDocumentOf`. `parseTechnicalNotes` aceita a base dos links e devolve `publishedAt`.
  - `contracts`: `technicalNoteSchema` ganha `document` e `publishedAt`, opcionais (os arquivos antigos seguem válidos). Novos: `technicalNoteSortKey` e `compareTechnicalNotes`, para ordenar da mais recente para a mais antiga.
  - `notifier`: a mensagem de `TECHNICAL_NOTE` traz a sigla do documento quando o payload a informa.

- Updated dependencies [84167a2]
  - @monitor-sefaz/contracts@0.3.0

## 0.1.4

### Patch Changes

- @monitor-sefaz/contracts@0.2.1

## 0.1.3

### Patch Changes

- Updated dependencies [96c625f]
- Updated dependencies [b055f90]
- Updated dependencies [017a27f]
- Updated dependencies [03cc474]
- Updated dependencies [b4cc59f]
  - @monitor-sefaz/contracts@0.2.0

## 0.1.2

### Patch Changes

- Updated dependencies [ad2d116]
  - @monitor-sefaz/contracts@0.1.2

## 0.1.1

### Patch Changes

- @monitor-sefaz/contracts@0.1.1
