---
'@monitor-sefaz/cli': minor
---

`status` e `watch` aceitam vários estados e vários documentos de uma vez: `status SP MG --doc nfe,cte`. Sai um quadro para cada estado e um código de saída só para tudo o que foi pedido. O `--json` tem o mesmo formato, com os serviços de todos.

Na biblioteca, `scopeOf`, `unreadIn`, `lacksReading`, `watch` e a opção `doc` dos quadros aceitam também uma lista, e `formatStatus` monta os quadros de vários estados. Em `Args`, o retorno de `parseArgs`, `uf` e `doc` viraram as listas `ufs` e `docs`.
