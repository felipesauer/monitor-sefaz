---
'@monitor-sefaz/cli': minor
---

Novo comando `uptime`: quanto cada serviço ficou no ar num mês (`--month 2026-12`) ou nos últimos dias (`--days 30`), com a mesma conta do relatório mensal do site e do `/api/v1/uptime`. Sem os dois, é o mês em andamento. Aceita UFs, `--doc` e `--json`. Quando parte do período não foi medida, avisa desde que dia há medida; um período sem medida é dito como tal e não vira 0%. O `DOC_ORDER` passa a ser exportado, e `unreadIn` e `lacksReading` aceitam qualquer lista com `document` e `uf`.
