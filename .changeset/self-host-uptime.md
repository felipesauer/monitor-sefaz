---
'@monitor-sefaz/contracts': minor
---

`normalizeServiceId` acerta a caixa de um id de serviço (`nfe:sp` vira `NFe:SP`), e `COLLECTION_STALE_AFTER_MS` e `COLLECTION_REMIND_EVERY_MS` dizem quando sai o aviso de coleta parada. No `uptimeResponseSchema`, `uptime` e `totalChecks` passam a contar só as checagens com leitura: "sem dados" (`ERROR`) é falha da fonte, e não da SEFAZ. O formato não muda. O `COLLECTION_STALE` mandado pelo self-host traz `payload.environment` e, se nenhuma rodada foi gravada desde o início da API, vem sem `payload.lastCollectionAt`.
