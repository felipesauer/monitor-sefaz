---
'@monitor-sefaz/contracts': minor
---

`ServiceStatus` ganha o campo opcional `latencyKind`: `server` quando `latencyMs` é a mediana da última hora da conexão e do handshake TLS com o webservice do autorizador, `source` quando é o tempo de baixar a página da fonte de status.
