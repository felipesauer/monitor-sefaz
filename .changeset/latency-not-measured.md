---
'@monitor-sefaz/contracts': patch
'@monitor-sefaz/core': patch
---

Um serviço com `latencyMs` 0 conta como não medido, e não entra na média de tempo (`averageLatency` e `avgLatencyMs` do `StatusReport`). Antes, as fontes que não medem o tempo puxavam a média para baixo.
