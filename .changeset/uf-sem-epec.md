---
'@monitor-sefaz/catalog': minor
---

O catálogo diz em quais UFs o EPEC é rejeitado: `catalog.isEpecBlocked(document, uf)` e `UFS_WITHOUT_EPEC`. Hoje são o PR e a PB, só na NF-e, desde 05/10/2026 (NT 2014.001). E `catalog.isContingencyAlwaysActive(document, uf)`, com `UFS_WITH_SVC_ALWAYS_ACTIVE`, marca a SVC-RS da NF-e do PR, que fica ativa por tempo indeterminado.
