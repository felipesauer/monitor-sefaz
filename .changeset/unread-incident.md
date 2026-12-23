---
'@monitor-sefaz/contracts': minor
---

O `recordIncidentRound` encerra, na última leitura, o trecho do serviço que passou 24 horas sem ser lido. Antes ele ficava aberto para sempre, e as quedas seguintes do mesmo autorizador entravam nele. O trecho ganha o campo opcional `lastReadAt`.
