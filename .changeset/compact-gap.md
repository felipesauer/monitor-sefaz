---
'@monitor-sefaz/contracts': minor
---

O `compactFromSeries` aceita `maxGapMs`: um intervalo maior que ele entre duas leituras vira "sem dados" (`ERROR`), em vez de manter o estado de antes. Sem o argumento, nada muda.
