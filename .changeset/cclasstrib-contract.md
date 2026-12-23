---
'@monitor-sefaz/contracts': minor
---

Contrato do `cclasstrib.json`: a tabela oficial de CST e cClassTrib do IBS e da CBS, lida uma vez por dia, com o que entrou, saiu e mudou em cada leitura (`classTribFileSchema`, `CLASS_TRIB_PAGE_URL`). No `news.json`, cada leitura com mudança é uma publicação da categoria `technical-report`, com o `id` começando por `CLASS_TRIB_NEWS_PREFIX`. Nenhuma categoria nova: quem valida o feed com o contrato antigo segue lendo.
