---
'@monitor-sefaz/contracts': minor
---

Novo `KV_ROUND_KEY` (`round:v2`) com `encodeKvRound` e `decodeKvRound`: resumo, snapshot e histórico compacto num único valor do KV, uma linha cada. A coleta passa a custar uma escrita no KV em vez de duas. `LATEST_SNAPSHOT_KEY` e `COMPACT_HISTORY_KEY` continuam exportados para quem ainda lê as chaves antigas.
