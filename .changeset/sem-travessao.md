---
'@monitor-sefaz/core': patch
'@monitor-sefaz/notifier': patch
---

Valores ausentes passam a sair como "n/d" no lugar do travessão: o `xMotivo` vazio na consulta SOAP
do core e os campos sem número no resumo do notificador.
