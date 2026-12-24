---
'@monitor-sefaz/contracts': minor
---

O histórico compacto mostra "sem dados" para o serviço que ficou mais de três rodadas sem leitura, em vez de repetir o último estado. O `CompactHistoryDTO` ganha `unread`, opcional, e o `compactFromSeries` aceita uma `ReadingValidity`. No arquivo de ocorrências, a queda aberta termina na última rodada quando a coleta inteira para por mais de 24 horas.
