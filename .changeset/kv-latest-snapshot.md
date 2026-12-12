---
'@monitor-sefaz/contracts': minor
---

Adiciona `LATEST_SNAPSHOT_KEY`, `encodeLatestSnapshot` e `decodeLatestSnapshot`: guardam o resumo e o snapshot da última rodada num único valor de KV, que quem serve separa sem `JSON.parse`.
