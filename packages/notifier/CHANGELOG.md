# @monitor-sefaz/notifier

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
