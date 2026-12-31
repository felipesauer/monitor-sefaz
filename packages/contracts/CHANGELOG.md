# @monitor-sefaz/contracts

## 0.33.0

### Minor Changes

- 28d5740: Dois tipos novos de aviso para as paradas que o Portal DF-e do SVRS anuncia: `MAINTENANCE_ANNOUNCED`, para a parada nova, e `MAINTENANCE_CHANGED`, para a que mudou de dia ou de horário (`payload.change` `rescheduled`, com o horário antigo em `payload.previous`) ou saiu da agenda do portal (`cancelled`). Os canais mostram os documentos, o dia, o horário em Brasília e o link do aviso. O `NOTIFY_DOCUMENTS` vale para eles pela lista `payload.documents`, e o `pendingToRetry` guarda o aviso não entregue por até 3 dias, descartando o da parada que já passou.
- 94bdd46: Novo evento `TECHNICAL_NOTE_REMINDER`: o lembrete de que faltam poucos dias para a data de homologação ou de produção de uma Nota Técnica. O contracts passa a trazer a leitura dessas datas, que antes ficava só no site: `agendaNotes`, `noteEntries`, `rolloutDate`, `rolloutDates`, `exactRolloutDate`, `compareAgendaEntries`, `agendaDocumentLabel`, `AGENDA_KIND_LABEL`, `MONTH_NAMES` e `MONTH_ABBREVIATIONS`, também na entrada `lite`. O notifier escreve o lembrete em todos os canais ("NF-e e NFC-e, NT 2026.011 v1.10 entra em produção em 11/01/2027 (daqui a 7 dias)"), com o link da NT e uma linha a mais quando um aviso do portal mexe nas datas dela; o `pendingToRetry` só tenta de novo o lembrete no mesmo dia de Brasília. Quem filtra com `NOTIFY_EVENTS` recebe o lembrete só se incluir o tipo novo.

## 0.32.0

### Minor Changes

- 9e6f1cb: Novo `uptimePeriod`, com o schema `uptimePeriodSchema`: a disponibilidade de cada serviço num mês ou nos últimos dias, com a mesma conta do relatório do site. O `findUnusedFilter` reconhece o filtro `month`.

## 0.31.1

### Patch Changes

- 3004487: O catalog exporta `DOC_LABEL`, a sigla de exibição de cada documento (`DOC_LABEL.NFe` é "NF-e"). O contracts e o notifier passam a usar essa tabela, sem mudar nenhum texto.
- Updated dependencies [3004487]
  - @monitor-sefaz/catalog@0.9.0

## 0.31.0

### Minor Changes

- 07e2e7a: O selo SVG do status ("SEFAZ-MT | no ar") agora sai do pacote: `parseBadgePath` lê o caminho pedido, `badgeOf` escolhe o estado e `renderBadgeSvg` desenha. São as mesmas regras do Worker e do self-host.

## 0.30.1

### Patch Changes

- 1df5126: `seedIncidentsFromHistory` grava em `updatedAt` a última leitura do histórico: a rodada seguinte não encerra mais em 1970 a queda em andamento, que perdia a hora em que começou.

## 0.30.0

### Minor Changes

- 1e3a8e3: `findUnusedFilter` acha, entre os parâmetros de um pedido, o filtro escrito com outro nome (`?doc=nfe`) ou que a rota não tem, e diz o que usar.

## 0.29.0

### Minor Changes

- 12a4e3a: Adiciona statusListQuerySchema para normalizar filtros de UFs e documentos separados por vírgula ou repetidos, rejeitando qualquer item inválido. O contrato de statusQuerySchema com valores únicos continua disponível sem mudanças.

## 0.28.2

### Patch Changes

- ff0fa9b: Corrige a validação de statusQuerySchema: normaliza UF e documento em qualquer caixa, inclusive os documentos com hífen, e rejeita filtros desconhecidos com orientação sobre os valores aceitos.

## 0.28.1

### Patch Changes

- a30e76f: Um serviço com `latencyMs` 0 conta como não medido, e não entra na média de tempo (`averageLatency` e `avgLatencyMs` do `StatusReport`). Antes, as fontes que não medem o tempo puxavam a média para baixo.

## 0.28.0

### Minor Changes

- 08107d3: O pacote exporta `SEVERITY`, a ordem de gravidade dos estados (`DOWN`, `SLOWDOWN`, `ERROR`, `CONTINGENCY`, `OPERATIONAL`) que o arquivo de ocorrências já usava para guardar o pior estado de um trecho.

## 0.27.0

### Minor Changes

- bf241dc: Novo evento `BRAZIL_PROBE_RECOVERED`: a medida de latência feita de São Paulo voltou depois de um `BRAZIL_PROBE_STALE`. Ele traz o tempo em que ela não chegou, e vai aos mesmos canais.
- dc9523e: Evento novo, `COLLECTION_RECOVERED`: a coleta voltou depois de parar. `payload.minutes` traz quanto tempo ela ficou parada e `payload.lastCollectionAt`, a última rodada antes disso.
- ef91151: O histórico compacto mostra "sem dados" para o serviço que ficou mais de três rodadas sem leitura, em vez de repetir o último estado. O `CompactHistoryDTO` ganha `unread`, opcional, e o `compactFromSeries` aceita uma `ReadingValidity`. No arquivo de ocorrências, a queda aberta termina na última rodada quando a coleta inteira para por mais de 24 horas.

### Patch Changes

- d5c32b4: A média de tempo por hora do histórico dá o mesmo peso a cada leitura; antes, a última valia metade. O `CompactHistoryDTO` ganha `latencySamples`, opcional, com quantas leituras a hora em curso já juntou.
- 24d6963: Textos mais claros nos avisos ("Fonte oficial com falha", "Saiu da contingência"), nas respostas do MCP, nos READMEs e na documentação do código.
- Updated dependencies [24d6963]
  - @monitor-sefaz/catalog@0.8.1

## 0.26.0

### Minor Changes

- cfa7847: O `compactFromSeries` aceita `maxGapMs`: um intervalo maior que ele entre duas leituras vira "sem dados" (`ERROR`), em vez de manter o estado de antes. Sem o argumento, nada muda.
- cfa7847: `expandCompactHistory` e `expandAllSeries` aceitam `worstState: true`: cada ponto traz também o pior estado até o ponto seguinte, para uma queda curta não sumir num gráfico de um ponto por hora. O `state`, de onde sai a disponibilidade, não muda, e sem a opção o resultado é o de antes. A entrada `lite` passa a ter `recordIncidentRound`.
- 06f343e: A entrada `lite`, sem o Zod, passa a ter as funções das publicações: `newsYear`, `newsSortKey`, `isPortalFileLink`, `latestNotes`, `noteKey`, `noteNumber`, `noteVersion`, `NOTE_DATES_MAX_AGE_MS`, `CLASS_TRIB_PAGE_URL` e `CLASS_TRIB_NEWS_PREFIX`. A entrada principal continua com todas.
- cfa7847: O `recordIncidentRound` encerra, na última leitura, o trecho do serviço que passou 24 horas sem ser lido. Antes ele ficava aberto para sempre, e as quedas seguintes do mesmo autorizador entravam nele. O trecho ganha o campo opcional `lastReadAt`.

## 0.25.0

### Minor Changes

- 7aac0eb: `require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.

### Patch Changes

- Updated dependencies [7aac0eb]
  - @monitor-sefaz/catalog@0.8.0

## 0.24.0

### Minor Changes

- 7b9409c: `newsItemSchema` ganha dois campos opcionais: `rolloutReadAt`, com a hora em que a tabela de datas da Nota Técnica foi lida, e `dateNotice`, com as Notas Técnicas (documento e número) cujas datas um aviso do portal muda. `rollout` passa a vir também nas Notas Técnicas dos outros documentos, sem o `note`, que segue só no BP-e e nos atos. Novas funções para lidar com as versões de uma NT: `noteNumber`, `noteVersion`, `noteKey`, `latestNotes` e `isSchemaPackage`. Os arquivos sem os campos novos continuam válidos.
- f2d1910: Contrato do `cclasstrib.json`: a tabela oficial de CST e cClassTrib do IBS e da CBS, lida uma vez por dia, com o que entrou, saiu e mudou em cada leitura (`classTribFileSchema`, `CLASS_TRIB_PAGE_URL`). No `news.json`, cada leitura com mudança é uma publicação da categoria `technical-report`, com o `id` começando por `CLASS_TRIB_NEWS_PREFIX`. Nenhuma categoria nova: quem valida o feed com o contrato antigo segue lendo.
- 6629d2b: Contrato novo para a adesão dos municípios à NFS-e Nacional (`nfse-municipalities.json`): `nfseMunicipalitiesFileSchema`, com a data da lista oficial, quando ela foi conferida e, por UF, cada município com o nome, o estado e o início de vigência do convênio. `nfseMunicipalityStatusSchema` separa quem só aderiu (`inactive`) de quem já opera (`active`) e de quem opera com o emissor nacional habilitado (`issuer`).
- 1571371: `nfseServiceSchema` ganha o campo opcional `unread`: a rodada ficou sem leitura daquela API da NFS-e, porque a coleta não conseguiu conectar mas uma sonda no Brasil alcançou o servidor. Com `unread: true`, `status` e `since` repetem a última leitura, e `httpStatus`, `handshakeMs` e `responseMs` vêm `null`: mostre "sem leitura", e não o estado. Os arquivos sem o campo continuam válidos, e quem lê com o contrato antigo ignora o campo.
- 95531a0: Paradas programadas que o SVRS anuncia. O `@monitor-sefaz/contracts` ganha o `maintenanceFileSchema` (o `maintenance.json` da coleta: as próximas paradas com data, os avisos sem data e o que o quadro "Janela de Manutenção" do portal diz do próximo domingo) e as funções `nextSvrsWindow`, `isWindowClear`, `freshWindow`, `outageSpan` e `upcomingOutages`, também na entrada `lite`. No `@monitor-sefaz/core`, o `parseSvrsMaintenanceWindow` lê esse quadro, o `parseSvrsPublications` devolve também quem publicou (`agency`), e o texto dos avisos não traz mais a folha de estilo colada do Word.
- 8dcbba8: `normalizeServiceId` acerta a caixa de um id de serviço (`nfe:sp` vira `NFe:SP`), e `COLLECTION_STALE_AFTER_MS` e `COLLECTION_REMIND_EVERY_MS` dizem quando sai o aviso de coleta parada. No `uptimeResponseSchema`, `uptime` e `totalChecks` passam a contar só as checagens com leitura: "sem dados" (`ERROR`) é falha da fonte, e não da SEFAZ. O formato não muda. O `COLLECTION_STALE` mandado pelo self-host traz `payload.environment` e, se nenhuma rodada foi gravada desde o início da API, vem sem `payload.lastCollectionAt`.

## 0.23.0

### Minor Changes

- 98b1821: Evento novo, `SOURCE_RECOVERED`: a fonte oficial que tinha virado `SOURCE_DEGRADED` voltou a cobrir o esperado. Vale em `NOTIFY_EVENTS` e tem texto em todos os canais.
- fac1211: O resumo separa os serviços sem leitura. `failing` agora conta só o que está fora do ar ou instável, `unread` diz quantos ficaram sem leitura porque a fonte do monitor não respondeu, e `availability` é a porcentagem entre os serviços lidos. Antes, uma fonte fora do ar aparecia como queda da SEFAZ. O `contracts` exporta `summarizeServices` e `isFailing`, o `StatusReport` do `core` faz a mesma conta e o resumo diário do `notifier` mostra os serviços sem leitura.

### Patch Changes

- d8ccac8: `pushSubscriptionSchema` valida melhor as chaves da assinatura de avisos no navegador: `p256dh` tem de ser um ponto P-256 de 65 bytes e `auth`, 16 bytes, os dois em base64url, como o navegador entrega. Uma assinatura vinda de `PushSubscription.toJSON()` continua aceita.
- Updated dependencies [bbdb8c4]
  - @monitor-sefaz/catalog@0.7.0

## 0.22.0

### Minor Changes

- 1c32d1c: Nova fonte de status oficial: a página de disponibilidade da SEFAZ-MS (`sefazms`). Ela traz o estado da consulta de status de NF-e, NFC-e, CT-e, BP-e, NFCom e NF3e de MS, e entra no consenso depois da SEFA-PR e antes do IntegraNotas. A NF3e de MS passa a ter leitura. O `cStat` dessa fonte é derivado do estado, como na Receita. Quem lê o campo `source` com o contrato antigo continua funcionando, porque a leitura é tolerante.

## 0.21.0

### Minor Changes

- 3a234c4: Área do BP-e: `newsItemSchema` ganha `summary`, `taxReform` e `rollout` (o cronograma de
  implantação da Nota Técnica), os avisos no navegador aceitam `BPE` e `BPE_NT`, e o core lê os
  avisos, as notícias e os schemas do portal DF-e do SVRS com `parseSvrsPublications`.
  No MCP, o `list_sefaz_news` mostra a data de produção das Notas Técnicas que a têm.
- 3a234c4: Ajustes da revisão da área do BP-e. No contrato, `NEWS_MAX_ITEMS` passa de 150 para 200, para as
  publicações do BP-e não tirarem do feed as Notas Técnicas mais antigas dos outros documentos;
  `newsItemSchema` ganha o `noteAttempts` opcional (quantas vezes a leitura do PDF falhou); e o
  `isTaxReform` só reconhece as siglas IBS, CBS, RTC e CGIBS em maiúsculas. No MCP, todo texto vindo
  do `news.json` (título, fonte, resumo, cronograma, conteúdo da NT e datas) sai sem caracteres de
  controle e com tamanho limitado, e o conteúdo fora do formato é descartado item a item em vez de
  derrubar a ferramenta.
- 3a234c4: MCP: ferramenta nova `list_sefaz_changes`, com o que vai mudar no BP-e, o prazo, os eventos, as
  rejeições e em que cada Nota Técnica mexe. O `list_sefaz_news` ganha busca por palavra, período e
  reforma tributária, e o `get_svrs_maintenance` mostra os avisos de parada. As respostas dizem o que
  o monitor não lê, em vez de "nenhuma queda", e um parâmetro desconhecido volta como erro. No
  contrato, `newsItemSchema` ganha `note` e `incidentArchiveSchema` ganha `readSince`.
- 4d7d6be: Nova fonte de status: a API pública do Monitor Nacional DF-e, da SEFA-PR (`SefaPrCollector`). Ela traz o `cStat` real da consulta de status dos autorizadores próprios que nenhuma página pública cobre: o BP-e de MG, MS, MT, PR e SP e a NF3e de MG e PR. Só devolve o serviço quando o autorizador do catálogo é o mesmo que a SEFA-PR publica, recusa a resposta de outro documento ou ambiente, e descarta leitura com mais de 15 minutos. Faz uma requisição por documento, sem novas tentativas. O `StatusCollectorLike` ganha o `expectedServices()` opcional, para a cobertura de uma fonte que cobre só parte do documento não virar drift falso; no `SefaPrCollector`, ele conta só os autorizadores que a SEFA-PR publicou na última rodada. No contrato, o enum `statusSource` ganha `sefapr`. O `ConsensusCollector.createForNode()` já a inclui, atrás de um disjuntor (`withSefaPrBreaker`) que para de chamar a API até o prazo de um 429 ou por 30 minutos depois de 4 falhas seguidas; quem roda um processo por coleta passa um `SefaPrBreakerStore` para guardar o estado.
- 4d7d6be: Os schemas passam a ler uma fonte de status que ainda não conhecem sem recusar o registro: no serviço, no ponto de histórico e no evento, o `source` desconhecido vira `undefined`; no resumo, a saúde dessa fonte sai da lista. Valor que não é texto continua recusado, e o JSON Schema de saída continua listando só as fontes do contrato. Novos `STATUS_SOURCES` e `isKnownStatusSource()`, também na entrada `/lite` (sem o Zod), para quem precisa filtrar ou listar as fontes. Quem lê um arquivo para completá-lo e gravá-lo de volta (como o histórico da coleta) deve validar pelo schema e gravar o JSON lido, senão apaga a fonte que ainda não conhece. No core, o `stateToCStat` das três fontes virou uma função só. A única diferença é a contingência na fonte da Receita, que passa a dar 107 em vez de `null`; essa fonte não produz esse estado hoje.

## 0.20.0

### Minor Changes

- ba6e803: As assinaturas de aviso no navegador aceitam a chave `NT`, para quem quer saber quando sai uma Nota Técnica nova.
- 33825ec: O relatório mensal ganha o campo opcional `nfse`: a disponibilidade de cada API da NFS-e Nacional (Sefin e ADN) no mês, com as quedas que começaram nele e os dias medidos.

## 0.19.0

### Minor Changes

- af54724: Avisos da NFS-e Nacional: os eventos `NFSE_DOWN` e `NFSE_RECOVERED` (Sefin Nacional ou ADN caiu ou voltou, depois de duas rodadas seguidas fora), a chave `NFSE` nas assinaturas de aviso no navegador (`PUSH_TOPICS`) e a lista `incidents` no `nfse.json`, com as quedas dos últimos 7 dias.

## 0.18.0

### Minor Changes

- daf4681: Novo `nfseFileSchema` (`nfse.json`): a disponibilidade das APIs do Sistema Nacional da NFS-e (Sefin Nacional e ADN), com as últimas 24 h e o uptime de 7 dias.
- 99e8e8f: Novos schemas do relatório mensal (`monthlyReportsFileSchema`, `monthlyReportSchema` e os tipos `MonthlyReportsFileDTO`, `MonthlyReportDTO`, `MonthlyReportUfDTO`, `MonthlyReportIncidentDTO` e `UptimeCountDTO`), para o `monthly-reports.json` que a coleta grava no dia 1º de cada mês com o retrato do mês que fechou.
- caf207e: `brazil-latency.json` ganha `globalping`: os serviços cujo servidor recusa a Cloudflare e foi medido por uma sonda da rede Globalping no Brasil.

### Patch Changes

- Updated dependencies [f9c6a10]
  - @monitor-sefaz/catalog@0.6.0

## 0.17.0

### Minor Changes

- d2e0000: Evento novo `OFFICIAL_PUBLICATION`: um Ajuste SINIEF ou Informe Técnico novo no Portal da NF-e. O payload traz `category` (`legislation` ou `technical-report`), `title`, `link`, `documents` e `publishedAt`, e todos os canais o descrevem como `[Ajuste SINIEF · NF-e, NFC-e] Ajuste SINIEF 12/2026`.
- 9f81750: O feed de publicações não põe mais um ato antigo no topo só porque a coleta o viu hoje: sem data de publicação, `newsSortKey` usa o ano do ato ("Ajuste SINIEF 01/20" fica em 2020). Novos `actYear` e `newsYear` dão esse ano, e `isPortalFileLink` com `PORTAL_FILE_HOSTS` dizem se um link é um arquivo dos portais oficiais (o que o Worker repassa em `GET /pdf` para abrir no navegador).
- 7fb641e: Os PDFs do Portal da NF-e passam a abrir no leitor do site. O Worker não alcança esse portal (a raiz do certificado dele, ISRG Root YR, ainda não é reconhecida pelo `fetch` do Cloudflare), então a coleta, que confia nessa raiz, guarda uma cópia dos PDFs recentes. Novos em `@monitor-sefaz/contracts`: o campo opcional `pdfCopy` das publicações, `PDF_COPY_HOSTS` e `wantsPdfCopy`. Novo em `@monitor-sefaz/core`: `createHttpPdfFetcher`, que baixa um PDF dos portais e só devolve os bytes quando a resposta é mesmo um PDF.

### Patch Changes

- 72d3d9c: README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.

## 0.16.0

### Minor Changes

- b42f55a: Nova entrada `@monitor-sefaz/contracts/lite`, com as funções e constantes que não dependem do Zod (`isUp`, `PERIOD_MS`, `expandAllSeries`, `uptimeDay` e outras). A entrada principal continua igual.

## 0.15.0

### Minor Changes

- 3f8d11f: `authorizerDetailSchema` ganha `readAt` opcional: o horário da última leitura de um autorizador cuja página não carregou na coleta atual.

## 0.14.0

### Minor Changes

- 7452827: Novo `compactFromSeries`: converte séries de pontos (o `history.json`) para o formato compacto do histórico, com a média exata da latência por hora.
- f93702c: `brazil-latency.json` ganha `estimated`: os serviços cujo servidor só aceitou a conexão vinda de São Paulo, com o número estimado pelo tempo da conexão.

## 0.13.0

### Minor Changes

- f91a585: `brazilLatencySchema` ganha `history`, as últimas 24 h da medida de São Paulo em intervalos de 15 minutos, uma série por servidor e o índice da série de cada serviço.
- 31b2a24: `serviceStatusSchema` ganha `latencyFrom` (opcional, `'sao-paulo'`), que diz quando o tempo do servidor foi medido pelo Worker perto de São Paulo; `brazilLatencySchema` ganha `collector`, a medida da coleta dos mesmos serviços para a comparação.

## 0.12.0

### Minor Changes

- 218a07f: Novo evento `BRAZIL_PROBE_STALE` (a medida de latência feita de São Paulo parou de chegar), com título e descrição nos canais do notifier, e `brazilProbeAlertedAt` no estado do notifier para não repetir o aviso a cada coleta.

## 0.11.0

### Minor Changes

- 8a8b7d4: `brazilLatencySchema`: latência até o 1º byte medida a partir de São Paulo, por serviço (`brazil-latency.json`).
- bf4fc49: Chaves VAPID guardadas no KV: `PUSH_VAPID_KEY` e `vapidKeysSchema`.

## 0.10.0

### Minor Changes

- 0720f90: Arquivo de ocorrências de 90 dias (`incidents.json`): schema `incidentArchiveSchema` e as funções `recordIncidentRound`, `seedIncidentsFromHistory` e `pruneIncidentArchive`.
- 0e67e53: Esquemas dos avisos no navegador (Web Push): assinatura, pedido de cadastro por UF, registro no KV e a mensagem entregue, com a lista de serviços de push aceitos.

## 0.9.0

### Minor Changes

- 9ce0b3d: `ServiceStatus` ganha o campo opcional `latencyKind`: `server` quando `latencyMs` é a mediana da última hora da conexão e do handshake TLS com o webservice do autorizador, `source` quando é o tempo de baixar a página da fonte de status.

## 0.8.0

### Minor Changes

- bc7f7a8: Disponibilidade por dia de cada serviço (`uptimeDailySchema`, publicado como `uptime-daily.json`), com as funções para somar uma rodada, preencher os dias anteriores a partir do `history.json`, podar a retenção e juntar os dias em meses (`monthlyUptime`).

## 0.7.0

### Minor Changes

- ae3d4d4: Novo tipo de evento `COLLECTION_STALE` ("Coleta parada"), emitido quando o monitor fica tempo demais sem uma coleta nova. O notifier formata o aviso com há quantos minutos chegou a última rodada.

## 0.6.0

### Minor Changes

- 6a3428e: Novo `KV_ROUND_KEY` (`round:v2`) com `encodeKvRound` e `decodeKvRound`: resumo, snapshot e histórico compacto num único valor do KV, uma linha cada. A coleta passa a custar uma escrita no KV em vez de duas. `LATEST_SNAPSHOT_KEY` e `COMPACT_HISTORY_KEY` continuam exportados para quem ainda lê as chaves antigas.

## 0.5.0

### Minor Changes

- 0c174fb: Adiciona o contrato do feed de notícias (`newsItemSchema`, `newsFileSchema`, `NEWS_MAX_ITEMS`,
  `newsSortKey` e `compareNewsItems`), lido pela nova aba de notícias do site.

## 0.4.0

### Minor Changes

- 056de23: Adiciona `LATEST_SNAPSHOT_KEY`, `encodeLatestSnapshot` e `decodeLatestSnapshot`: guardam o resumo e o snapshot da última rodada num único valor de KV, que quem serve separa sem `JSON.parse`.

## 0.3.0

### Minor Changes

- 84167a2: As Notas Técnicas passam a vir de todos os documentos do monitor, cada uma com o documento a que se refere: NF-e/NFC-e, NF3e e NFCom do portal da NF-e; CT-e e BP-e do portal do CT-e; MDF-e e DC-e do portal DF-e do SVRS.

  - `core`: `TechnicalNote` ganha `document` e `publishedAt`. O `TechnicalNotesProvider` lê as listas de `TECHNICAL_NOTES_SOURCES` em paralelo (uma que falha não derruba as outras) e ganha `fetchWithDiagnostics`. Novos: `parseSvrsTechnicalNotes`, `publishedAtFromTitle`, `ctePortalDocumentOf`. `parseTechnicalNotes` aceita a base dos links e devolve `publishedAt`.
  - `contracts`: `technicalNoteSchema` ganha `document` e `publishedAt`, opcionais (os arquivos antigos seguem válidos). Novos: `technicalNoteSortKey` e `compareTechnicalNotes`, para ordenar da mais recente para a mais antiga.
  - `notifier`: a mensagem de `TECHNICAL_NOTE` traz a sigla do documento quando o payload a informa.

## 0.2.1

### Patch Changes

- Updated dependencies [9c99cab]
- Updated dependencies [29ce6ca]
  - @monitor-sefaz/catalog@0.5.0

## 0.2.0

### Minor Changes

- 96c625f: Exporta o `CompactHistoryStore`, que lê e grava o histórico compacto sobre qualquer armazenamento chave → texto (a interface `TextStore`, com `get` e `put`), e as constantes `COMPACT_HISTORY_KEY`, `COMPACT_HISTORY_STEP_MS` (5 min) e `COMPACT_HISTORY_RETENTION_MS` (72 h). Antes isso vivia só dentro do Cloudflare Worker do monitor. Agora o Worker o lê pelo binding do KV, e a coleta do GitHub Actions o grava pela API REST do Cloudflare, com a mesma chave e a mesma regra de poda. Nada do que já existia muda.
- b055f90: Camada de detalhe por autorizador × ambiente × serviço: o estado de cada operação (autorização, consulta, eventos, status…) que o SVRS e a página da Receita já publicam e que o consenso reduzia a um estado só.

  - `@monitor-sefaz/contracts`: `detailSnapshotSchema`, `authorizerDetailSchema` e `operationStatusSchema`, com os tipos `DetailSnapshotDTO`, `AuthorizerDetailDTO` e `OperationStatusDTO`.
  - `@monitor-sefaz/core`:
    - `DetailCollector` monta o detalhe a partir das páginas já baixadas numa rodada (`PageLog`), mais as páginas de homologação da Receita (`HOMOLOGATION_AVAILABILITY_URLS`).
    - `ConsensusCollector.createForNode` aceita um `PageLog` opcional como terceiro argumento e grava nele as páginas do SVRS e da Receita.
    - `HttpAvailabilityProvider` ganha um gancho `onPage` opcional (quarto argumento do construtor) e o método `fetchPage`.
    - `AvailabilityParser` ganha `parseOperations`, que lê todas as colunas de serviço, com o nome do cabeçalho.
    - `recordingSvrsFetcher` guarda as páginas baixadas por um fetcher do SVRS.

- 03cc474: O histórico ganha a janela de 6h: `historyPeriodSchema` aceita `'6h'` (além de `'24h'` e `'72h'`) e `PERIOD_MS['6h']` vale 6 horas. Quem tiver um `Record<HistoryPeriod, …>` exaustivo precisa acrescentar a chave `'6h'`.
- b4cc59f: Passa a usar o zod 4 (4.6.7), que corrige a vulnerabilidade GHSA-mrhx-c7xc-m3w5 (consumo de memória ao validar coleções grandes com restrições).

  Os esquemas exportados continuam com os mesmos nomes, os mesmos campos e a mesma regra de validação: os snapshots, o histórico, o resumo e as notas técnicas são aceitos exatamente como antes. O que muda para quem consome o pacote:

  - Os esquemas agora são objetos do zod 4. Quem os compõe com código próprio em zod 3 (`.extend`, `z.union` e afins) precisa atualizar para o zod 4. Quem só chama `.parse`/`.safeParse` ou usa os tipos `*DTO` não precisa mudar nada.
  - Os códigos de erro seguem o zod 4: um valor fora de um enum vem como `invalid_value`, em vez de `invalid_enum_value`.

### Patch Changes

- 017a27f: A cobertura de cada fonte do consenso passa a ser medida só sobre os documentos que ela publica.

  - `@monitor-sefaz/core`: `StatusCollectorLike` ganha o método opcional `supportedDocuments()`. O `SvrsCollector`, o `AvailabilityCollector` (que conta MDF-e e DC-e, derivados do SVRS) e o `IntegraNotasCollector` passam a implementá-lo. Em `collectWithDiagnostics`, o `expected` de cada fonte vira o número de serviços do catálogo nesses documentos, e o `degraded` usa esse número. Antes, todo `expected` era o catálogo inteiro, e um documento que só parte das fontes publica empurrava as outras para baixo do piso. Um coletor próprio que não implemente o método continua medido sobre o catálogo inteiro, como antes.
  - `@monitor-sefaz/contracts`: a documentação de `SourceHealthDTO.expected` passa a descrever o novo significado. O formato do campo não muda.

- Updated dependencies [e7b12b3]
- Updated dependencies [66c5890]
  - @monitor-sefaz/catalog@0.4.0

## 0.1.2

### Patch Changes

- ad2d116: README: a estimativa do histórico compacto agora considera os 162 serviços do catálogo (6 documentos × 27 UFs), cerca de 275 KB para 72h.
- Updated dependencies [ced8f08]
  - @monitor-sefaz/catalog@0.3.0

## 0.1.1

### Patch Changes

- Updated dependencies [e0a6aae]
  - @monitor-sefaz/catalog@0.2.0
