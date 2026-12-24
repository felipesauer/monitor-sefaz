---
'@monitor-sefaz/contracts': patch
---

A média de tempo por hora do histórico dá o mesmo peso a cada leitura; antes, a última valia metade. O `CompactHistoryDTO` ganha `latencySamples`, opcional, com quantas leituras a hora em curso já juntou.
