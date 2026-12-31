# @monitor-sefaz/core

## 0.17.0

### Minor Changes

- 4813043: O core passa a medir a NFS-e Nacional (Sefin Nacional e ADN), a mesma medição que a coleta do site usava por conta própria: `checkNfse` mede as APIs, `recordNfse` guarda a rodada na janela de 7 dias, `nfseFile` monta o arquivo `nfse.json`, `nfseIncidents` lista as quedas e `nfseEvents` dá os avisos `NFSE_DOWN` e `NFSE_RECOVERED`. O `confirmNfse` recebe uma sonda no Brasil para separar a falha da rede de quem mede de uma queda de verdade. Os tipos (`NfseFile`, `NfseEvent` e os outros) têm o formato do `nfse.json` e dos avisos do `@monitor-sefaz/contracts`, sem depender dele.

## 0.16.0

### Minor Changes

- cb1421f: A fonte da SEFAZ-MS passa a valer pela última leitura boa quando a página não responde, com o horário dela e o limite de 15 minutos que já existia: a NF3e de MS, que não tem outra fonte, deixa de ficar sem estado por uma ou duas rodadas perdidas. O `SefazMsCollector` aceita um `SefazMsReadingStore` para guardar essa leitura (na memória, por padrão), o `ConsensusCollector.createForNode` o recebe no quinto argumento, e o motivo da falha fica em `lastError()`. O prazo da página cai de 15 para 10 segundos, e o de abrir a conexão, para 5.

## 0.15.2

### Patch Changes

- Updated dependencies [3004487]
  - @monitor-sefaz/catalog@0.9.0

## 0.15.1

### Patch Changes

- a30e76f: Um serviço com `latencyMs` 0 conta como não medido, e não entra na média de tempo (`averageLatency` e `avgLatencyMs` do `StatusReport`). Antes, as fontes que não medem o tempo puxavam a média para baixo.

## 0.15.0

### Minor Changes

- 1ed0520: O `AxiosSoapClient` agora confere se o certificado do servidor é mesmo da SEFAZ. Antes ele aceitava qualquer um, e alguém no meio da rede podia forjar o status. A cadeia SSL da ICP-Brasil vem no pacote, somada às raízes do Node e às de `NODE_EXTRA_CA_CERTS`. Um servidor que não confere dá `ServiceState.Error`, com o motivo em `error`; para voltar ao comportamento antigo, passe `rejectUnauthorized: false`. As consultas aos portais também passam a usar as raízes de `NODE_EXTRA_CA_CERTS`. O pacote exporta `sefazCertificates()`, a lista que ele usa.

## 0.14.0

### Minor Changes

- da0b480: O `error` do `SourceHealth` diz também por que cada documento não foi lido ("NFe, CTe: timeout; BPe: HTTP 403"), e não só quando a fonte inteira falha. Uma página do SVRS com HTTP diferente de 200 mostra o código dela.

### Patch Changes

- 24d6963: Textos mais claros nos avisos ("Fonte oficial com falha", "Saiu da contingência"), nas respostas do MCP, nos READMEs e na documentação do código.
- eac0e52: As leituras dos portais desistem de uma resposta maior que 10 MB, e uma página da SEFAZ-MS malformada não trava mais a leitura.
- de90f81: As listas do SVRS trazem também a Nota Técnica de título abreviado, como a "NT 2024.001 v1.40" da DC-e.
- e7ec9d5: Com o certificado A1 (`STATUS_SOURCE=soap`), a consulta de status do CT-e e da DC-e usa os elementos dos schemas oficiais, `consStatServCTe` e `consStatServDCe`, e lê a resposta com o nome certo. Antes, os dois documentos ficavam sem leitura.
- ef91151: Um webservice que o SVRS parou de conferir há mais de 15 minutos não decide mais o estado do autorizador: parado no vermelho, ele punha 16 estados fora do ar com os outros em dia.
- Updated dependencies [24d6963]
  - @monitor-sefaz/catalog@0.8.1

## 0.13.1

### Patch Changes

- cdb8bb2: Um portal que manda a resposta aos poucos, sem terminar, não prende mais a leitura. O `AxiosSoapClient`, o `HttpAvailabilityProvider` e os fetchers HTTP (SVRS, SEFA-PR, SEFAZ-MS, IntegraNotas, Notas Técnicas e PDFs) desistem quando a resposta inteira passa do dobro do `timeoutMs`, com o mesmo erro do timeout (`ECONNABORTED`). O `timeoutMs` continua valendo para a espera até a resposta começar e para o tempo parado.

## 0.13.0

### Minor Changes

- 7aac0eb: `require()` do pacote funciona nos Nodes que carregam ESM com ele (20.19, 22.12 ou mais novo); antes falhava com `ERR_PACKAGE_PATH_NOT_EXPORTED`. O `import` não muda.

### Patch Changes

- Updated dependencies [7aac0eb]
  - @monitor-sefaz/catalog@0.8.0

## 0.12.0

### Minor Changes

- f2d1910: `createHttpPageFetcher`: baixa uma página de portal como texto, com prazo para a resposta inteira e teto de bytes. Lança quando o status não é 200.
- 95531a0: Paradas programadas que o SVRS anuncia. O `@monitor-sefaz/contracts` ganha o `maintenanceFileSchema` (o `maintenance.json` da coleta: as próximas paradas com data, os avisos sem data e o que o quadro "Janela de Manutenção" do portal diz do próximo domingo) e as funções `nextSvrsWindow`, `isWindowClear`, `freshWindow`, `outageSpan` e `upcomingOutages`, também na entrada `lite`. No `@monitor-sefaz/core`, o `parseSvrsMaintenanceWindow` lê esse quadro, o `parseSvrsPublications` devolve também quem publicou (`agency`), e o texto dos avisos não traz mais a folha de estilo colada do Word.
- ce94349: As fontes dos portais (Receita e SVRS) desistem em 5 s de um servidor que não abre a conexão, em vez de esperar os 20 s da página em cada tentativa. Uma página que conectou e está lenta continua com o prazo inteiro.
- 3a3b0b5: O `AvailabilityCollector` lê a "Última Verificação" da página da Receita, a publica em `sourceCheckedAt` e descarta a página com mais de 30 minutos (`AVAILABILITY_MAX_AGE_MS`): parada no ar, ela seguia dizendo que estava tudo operacional. O parser do SVRS também deixa de aceitar um ícone verde ao lado de um cStat 108 ou 109, e conta o serviço caído que vier com outro nome na linha.
- dbea096: - `createHttpSefazMsFetcher` tenta a página da SEFAZ-MS mais uma vez quando ela falha: a NF3e de MS não tem outra fonte, e ficava sem leitura na rodada.
  - No `collectWithDiagnostics`, a fonte que falhou inteira traz o motivo em `error`.
- c9a679c: O `SvrsCollector` descarta a leitura do portal do SVRS com mais de 15 minutos (`SVRS_MAX_AGE_MS`): se o robô do SVRS travar com a página no ar, os serviços passam para a próxima fonte, em vez de seguirem no ar.

## 0.11.0

### Minor Changes

- fac1211: O resumo separa os serviços sem leitura. `failing` agora conta só o que está fora do ar ou instável, `unread` diz quantos ficaram sem leitura porque a fonte do monitor não respondeu, e `availability` é a porcentagem entre os serviços lidos. Antes, uma fonte fora do ar aparecia como queda da SEFAZ. O `contracts` exporta `summarizeServices` e `isFailing`, o `StatusReport` do `core` faz a mesma conta e o resumo diário do `notifier` mostra os serviços sem leitura.

### Patch Changes

- 98b1821: Mudança de formato num portal não estraga mais o status em silêncio. Com uma cor de ícone desconhecida na página do SVRS, o `SvrsParser` lê o texto ao lado dela; sem um texto conhecido, o autorizador fica em `Error`, e não mais instável. No `ConsensusCollector`, uma leitura em `Error` não vence a leitura conhecida de outra fonte e não conta em `collected`, então a fonte aparece como `degraded`; uma fonte sem nada coletado é sempre `degraded`, mesmo quando espera um serviço só. O `SefaPrCollector` espera uma lista fixa de serviços: um campo renomeado na API não dá mais 0 de 0.
- Updated dependencies [bbdb8c4]
  - @monitor-sefaz/catalog@0.7.0

## 0.10.0

### Minor Changes

- 1c32d1c: Nova fonte de status oficial: a página de disponibilidade da SEFAZ-MS (`sefazms`). Ela traz o estado da consulta de status de NF-e, NFC-e, CT-e, BP-e, NFCom e NF3e de MS, e entra no consenso depois da SEFA-PR e antes do IntegraNotas. A NF3e de MS passa a ter leitura. O `cStat` dessa fonte é derivado do estado, como na Receita. Quem lê o campo `source` com o contrato antigo continua funcionando, porque a leitura é tolerante.

## 0.9.0

### Minor Changes

- 3a234c4: Área do BP-e: `newsItemSchema` ganha `summary`, `taxReform` e `rollout` (o cronograma de
  implantação da Nota Técnica), os avisos no navegador aceitam `BPE` e `BPE_NT`, e o core lê os
  avisos, as notícias e os schemas do portal DF-e do SVRS com `parseSvrsPublications`.
  No MCP, o `list_sefaz_news` mostra a data de produção das Notas Técnicas que a têm.
- 4d7d6be: Nova fonte de status: a API pública do Monitor Nacional DF-e, da SEFA-PR (`SefaPrCollector`). Ela traz o `cStat` real da consulta de status dos autorizadores próprios que nenhuma página pública cobre: o BP-e de MG, MS, MT, PR e SP e a NF3e de MG e PR. Só devolve o serviço quando o autorizador do catálogo é o mesmo que a SEFA-PR publica, recusa a resposta de outro documento ou ambiente, e descarta leitura com mais de 15 minutos. Faz uma requisição por documento, sem novas tentativas. O `StatusCollectorLike` ganha o `expectedServices()` opcional, para a cobertura de uma fonte que cobre só parte do documento não virar drift falso; no `SefaPrCollector`, ele conta só os autorizadores que a SEFA-PR publicou na última rodada. No contrato, o enum `statusSource` ganha `sefapr`. O `ConsensusCollector.createForNode()` já a inclui, atrás de um disjuntor (`withSefaPrBreaker`) que para de chamar a API até o prazo de um 429 ou por 30 minutos depois de 4 falhas seguidas; quem roda um processo por coleta passa um `SefaPrBreakerStore` para guardar o estado.

### Patch Changes

- 2b7817c: Dependências do cliente dos portais atualizadas: `tough-cookie` 6 e `http-cookie-agent` 9 (as duas agora só em ESM, como o core já era; Node 22 ou mais novo, como o projeto já pedia). Nada muda na API do pacote.
- 4d7d6be: Os schemas passam a ler uma fonte de status que ainda não conhecem sem recusar o registro: no serviço, no ponto de histórico e no evento, o `source` desconhecido vira `undefined`; no resumo, a saúde dessa fonte sai da lista. Valor que não é texto continua recusado, e o JSON Schema de saída continua listando só as fontes do contrato. Novos `STATUS_SOURCES` e `isKnownStatusSource()`, também na entrada `/lite` (sem o Zod), para quem precisa filtrar ou listar as fontes. Quem lê um arquivo para completá-lo e gravá-lo de volta (como o histórico da coleta) deve validar pelo schema e gravar o JSON lido, senão apaga a fonte que ainda não conhece. No core, o `stateToCStat` das três fontes virou uma função só. A única diferença é a contingência na fonte da Receita, que passa a dar 107 em vez de `null`; essa fonte não produz esse estado hoje.

## 0.8.2

### Patch Changes

- 6c763e7: O parser das listas de Notas Técnicas devolve o "+" que os portais da NF-e e do CT-e escrevem como espaço no código do arquivo (`conteudo=...`). Antes o espaço saía e o link ficava com um caractere a menos, sem abrir a NT.

## 0.8.1

### Patch Changes

- Updated dependencies [f9c6a10]
  - @monitor-sefaz/catalog@0.6.0

## 0.8.0

### Minor Changes

- 7fb641e: Os PDFs do Portal da NF-e passam a abrir no leitor do site. O Worker não alcança esse portal (a raiz do certificado dele, ISRG Root YR, ainda não é reconhecida pelo `fetch` do Cloudflare), então a coleta, que confia nessa raiz, guarda uma cópia dos PDFs recentes. Novos em `@monitor-sefaz/contracts`: o campo opcional `pdfCopy` das publicações, `PDF_COPY_HOSTS` e `wantsPdfCopy`. Novo em `@monitor-sefaz/core`: `createHttpPdfFetcher`, que baixa um PDF dos portais e só devolve os bytes quando a resposta é mesmo um PDF.

### Patch Changes

- 72d3d9c: README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.
- 33f55c9: Valores ausentes passam a sair como "n/d" no lugar do travessão: o `xMotivo` vazio na consulta SOAP
  do core e os campos sem número no resumo do notificador.

## 0.7.0

### Minor Changes

- 84167a2: As Notas Técnicas passam a vir de todos os documentos do monitor, cada uma com o documento a que se refere: NF-e/NFC-e, NF3e e NFCom do portal da NF-e; CT-e e BP-e do portal do CT-e; MDF-e e DC-e do portal DF-e do SVRS.

  - `core`: `TechnicalNote` ganha `document` e `publishedAt`. O `TechnicalNotesProvider` lê as listas de `TECHNICAL_NOTES_SOURCES` em paralelo (uma que falha não derruba as outras) e ganha `fetchWithDiagnostics`. Novos: `parseSvrsTechnicalNotes`, `publishedAtFromTitle`, `ctePortalDocumentOf`. `parseTechnicalNotes` aceita a base dos links e devolve `publishedAt`.
  - `contracts`: `technicalNoteSchema` ganha `document` e `publishedAt`, opcionais (os arquivos antigos seguem válidos). Novos: `technicalNoteSortKey` e `compareTechnicalNotes`, para ordenar da mais recente para a mais antiga.
  - `notifier`: a mensagem de `TECHNICAL_NOTE` traz a sigla do documento quando o payload a informa.

### Patch Changes

- 30bf090: O cliente dos portais (`createPortalClient`) passa a confiar também na ISRG Root YR, raiz nova da Let's Encrypt que o portal da NF-e (`www.nfe` e `hom.nfe.fazenda.gov.br`) usa desde dez/2026 e que ainda não está nas CAs do Node. Sem ela, a página de disponibilidade da NF-e/NFC-e e a lista de Notas Técnicas falhavam com "unable to get local issuer certificate". A verificação TLS continua ligada: a raiz é somada às CAs do Node.

  As Notas Técnicas passam a ser decodificadas pelo charset do header HTTP (a página vem em UTF-8, apesar do `<meta>` em ISO-8859-1), e os títulos deixam de sair com mojibake ("TÃ©cnica").

## 0.6.0

### Minor Changes

- 0799af2: O `IntegraNotasProvider` passa a ler a rota pública nova do IntegraNotas, `GET https://integranotas.com.br/api/sefaz/<doc>`. A rota antiga (`/doc/sefaz/monitor/<doc>` com o header `X-Requested-With`) passou a devolver o HTML do site, e a fonte zerava em toda coleta.

  Quebra: `mapIntegraNotasState` agora recebe só a `situacao` da API (`normal`, `instavel`, `lenta`, `parada`, `contingencia`) em vez de `(normal, svc, cor, tMed)`. `IntegraNotasRow.tMedSeconds` vale `null` quando a API não tem o tempo médio.

### Patch Changes

- 1e3769e: Atualiza as dependências `axios` (^1.22.0) e `fast-xml-parser` (^5.12.1).

## 0.5.0

### Minor Changes

- a01f4cc: A latência das fontes passa a ser medida com a conexão já aberta, e reflete o tempo de resposta da página, não o de abrir a conexão até ela. Antes, o cliente HTTP dos portais (`axios-cookiejar-support`) criava um agente novo a cada requisição, e cada busca pagava DNS, TCP e TLS de novo. Num runner fora do Brasil isso dava ~2,5 s para a página da Receita, que responde em ~0,1 s com a conexão aberta.

  - Novo `createPortalClient` (interno): cookie jar com `http-cookie-agent` e `keepAlive`, usado pela disponibilidade, pelo SVRS e pelas Notas Técnicas. A dependência `axios-cookiejar-support` sai do `core`.
  - `AvailabilityProviderLike.warmUp?(document)` e `IntegraNotasFetcher.warmUp?(url)`, opcionais: abrem a conexão com um `HEAD` antes da busca cronometrada. `HttpAvailabilityProvider` e `createHttpIntegraNotasFetcher` já os implementam; providers próprios sem eles continuam funcionando, com a medida incluindo a conexão.
  - Quem guarda histórico de `latencyMs` vai ver os valores caírem a partir desta versão: é a mudança de medida, não uma melhora da fonte.

- 9c99cab: Adiciona a NF3e (Nota Fiscal de Energia Elétrica Eletrônica, modelo 66) como oitavo documento.

  - `@monitor-sefaz/catalog`: `DocumentType.NF3e`, o mapa UF → autorizador (MG, MS, MT e PR próprios, as demais UFs no SVRS) e os endpoints de `NF3eStatusServico` dos cinco autorizadores, em produção e homologação, da "Relação de Serviços Web" do SVRS. `listAll` passa de 189 para 216 serviços.
  - `@monitor-sefaz/core`: `NF3eStatusEnvelopeBuilder` e `NF3eStatusParser` (`consStatServNF3e` / `retConsStatServNF3e`, versão 1.00, sem cabeçalho SOAP), registrados na `CheckerFactory`, e a página `Nf3e/Disponibilidade` do SVRS no `SvrsProvider`, que cobre 23 UFs. O IntegraNotas não publica o NF3e.

- 29ce6ca: Adiciona a NFCom (Nota Fiscal Fatura de Serviços de Comunicação Eletrônica, modelo 62) como sétimo documento.

  - `@monitor-sefaz/catalog`: `DocumentType.NFCom`, o mapa UF → autorizador (MG, MS e MT próprios, as demais UFs no SVRS) e os endpoints de `NFComStatusServico` dos quatro autorizadores, em produção e homologação, conferidos com a "Relação de Serviços Web" do SVRS. Quem itera `Object.values(DocumentType)` passa a receber a NFCom, e `listAll` passa de 162 para 189 serviços.
  - `@monitor-sefaz/core`: `NFComStatusEnvelopeBuilder` e `NFComStatusParser` (`consStatServNFCom` / `retConsStatServNFCom`, versão 1.00, sem cabeçalho SOAP), registrados na `CheckerFactory`. A página `Nfcom/Disponibilidade` do SVRS entra no `SvrsProvider` (24 UFs) e a rota `nfcom` entra no `IntegraNotasProvider` (27 UFs).

### Patch Changes

- Updated dependencies [9c99cab]
- Updated dependencies [29ce6ca]
  - @monitor-sefaz/catalog@0.5.0

## 0.4.0

### Minor Changes

- b055f90: Camada de detalhe por autorizador × ambiente × serviço: o estado de cada operação (autorização, consulta, eventos, status…) que o SVRS e a página da Receita já publicam e que o consenso reduzia a um estado só.

  - `@monitor-sefaz/contracts`: `detailSnapshotSchema`, `authorizerDetailSchema` e `operationStatusSchema`, com os tipos `DetailSnapshotDTO`, `AuthorizerDetailDTO` e `OperationStatusDTO`.
  - `@monitor-sefaz/core`:
    - `DetailCollector` monta o detalhe a partir das páginas já baixadas numa rodada (`PageLog`), mais as páginas de homologação da Receita (`HOMOLOGATION_AVAILABILITY_URLS`).
    - `ConsensusCollector.createForNode` aceita um `PageLog` opcional como terceiro argumento e grava nele as páginas do SVRS e da Receita.
    - `HttpAvailabilityProvider` ganha um gancho `onPage` opcional (quarto argumento do construtor) e o método `fetchPage`.
    - `AvailabilityParser` ganha `parseOperations`, que lê todas as colunas de serviço, com o nome do cabeçalho.
    - `recordingSvrsFetcher` guarda as páginas baixadas por um fetcher do SVRS.

- 017a27f: A cobertura de cada fonte do consenso passa a ser medida só sobre os documentos que ela publica.

  - `@monitor-sefaz/core`: `StatusCollectorLike` ganha o método opcional `supportedDocuments()`. O `SvrsCollector`, o `AvailabilityCollector` (que conta MDF-e e DC-e, derivados do SVRS) e o `IntegraNotasCollector` passam a implementá-lo. Em `collectWithDiagnostics`, o `expected` de cada fonte vira o número de serviços do catálogo nesses documentos, e o `degraded` usa esse número. Antes, todo `expected` era o catálogo inteiro, e um documento que só parte das fontes publica empurrava as outras para baixo do piso. Um coletor próprio que não implemente o método continua medido sobre o catálogo inteiro, como antes.
  - `@monitor-sefaz/contracts`: a documentação de `SourceHealthDTO.expected` passa a descrever o novo significado. O formato do campo não muda.

### Patch Changes

- 379515f: `SvrsCollector`, `AvailabilityCollector` e `IntegraNotasCollector` buscam as páginas dos documentos em paralelo, e não mais uma depois da outra. Com um portal fora do ar, cada página gasta as tentativas com timeout antes de desistir, e em série isso somava minutos por coleta (cerca de 6 minutos com o SVRS fora). O resultado continua na ordem dos documentos e uma página que falha continua não derrubando as outras.
- fe9fe01: O `SvrsProvider` passa a ler a NFC-e na página de disponibilidade da própria NFC-e (`/Nfce/Disponibilidade`), em vez da página da NF-e. As duas páginas têm webservices e cStat diferentes: a da NFC-e não lista o "WS Consulta Recibo" e traz outros códigos na consulta de situação. Por isso o estado da NFC-e vindo do SVRS refletia a infraestrutura da NF-e. `SVRS_URLS[DocumentType.NFCe]` muda de valor.
- Updated dependencies [e7b12b3]
- Updated dependencies [66c5890]
  - @monitor-sefaz/catalog@0.4.0

## 0.3.0

### Minor Changes

- ced8f08: Adiciona o BP-e (Bilhete de Passagem Eletrônico, modelo 63) como sexto documento.

  - `@monitor-sefaz/catalog`: `DocumentType.BPe`, os endpoints de `BPeStatusServico` dos seis autorizadores (MG, MS, MT, PR, SP e SVRS) e o mapa UF → autorizador, em que as demais UFs, inclusive o RS, delegam ao SVRS. Quem itera `Object.values(DocumentType)` passa a receber o BP-e, e `listAll` passa de 135 para 162 serviços.
  - `@monitor-sefaz/core`: `BPeStatusEnvelopeBuilder` e `BPeStatusParser` para a consulta SOAP (`consStatServBPe` / `retConsStatServBPe`, versão 1.00), registrados na `CheckerFactory`, e a página pública `Bpe/Disponibilidade` do SVRS no `SvrsProvider`, que cobre sem certificado as 22 UFs autorizadas ali.

### Patch Changes

- Updated dependencies [ced8f08]
  - @monitor-sefaz/catalog@0.3.0

## 0.2.0

### Minor Changes

- a427f54: O `axios-cookiejar-support` sobe para a v7, que só roda em Node 22 ou superior. Por isso o `@monitor-sefaz/core` passa a exigir Node 22: `engines.node` vai de `>=20` para `>=22`.

### Patch Changes

- Updated dependencies [e0a6aae]
  - @monitor-sefaz/catalog@0.2.0
