---
'@monitor-sefaz/contracts': minor
---

`nfseServiceSchema` ganha o campo opcional `unread`: a rodada ficou sem leitura daquela API da NFS-e, porque a coleta não conseguiu conectar mas uma sonda no Brasil alcançou o servidor. Com `unread: true`, `status` e `since` repetem a última leitura, e `httpStatus`, `handshakeMs` e `responseMs` vêm `null`: mostre "sem leitura", e não o estado. Os arquivos sem o campo continuam válidos, e quem lê com o contrato antigo ignora o campo.
