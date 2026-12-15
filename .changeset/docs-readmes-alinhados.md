---
'@monitor-sefaz/contracts': patch
'@monitor-sefaz/core': patch
'@monitor-sefaz/notifier': patch
'@monitor-sefaz/cli': patch
---

README revisado: o notifier lista o evento `BRAZIL_PROBE_STALE`; o contracts explica que o histórico vai junto com a rodada em `KV_ROUND_KEY` e completa a lista da entrada `lite`; o core não diz mais que o Worker coleta; o exemplo do cli mostra os seis documentos que o monitor lê no MT, com o cStat 109 para "Indisponível". Nenhuma mudança de código.
