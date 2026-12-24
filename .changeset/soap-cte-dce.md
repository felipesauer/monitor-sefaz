---
'@monitor-sefaz/core': patch
---

Com o certificado A1 (`STATUS_SOURCE=soap`), a consulta de status do CT-e e da DC-e usa os elementos dos schemas oficiais, `consStatServCTe` e `consStatServDCe`, e lê a resposta com o nome certo. Antes, os dois documentos ficavam sem leitura.
