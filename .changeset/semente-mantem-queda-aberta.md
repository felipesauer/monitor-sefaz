---
'@monitor-sefaz/contracts': patch
---

`seedIncidentsFromHistory` grava em `updatedAt` a última leitura do histórico: a rodada seguinte não encerra mais em 1970 a queda em andamento, que perdia a hora em que começou.
