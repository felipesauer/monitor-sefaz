---
'@monitor-sefaz/core': minor
---

O `IntegraNotasProvider` passa a ler a rota pública nova do IntegraNotas, `GET https://integranotas.com.br/api/sefaz/<doc>`. A rota antiga (`/doc/sefaz/monitor/<doc>` com o header `X-Requested-With`) passou a devolver o HTML do site, e a fonte zerava em toda coleta.

Quebra: `mapIntegraNotasState` agora recebe só a `situacao` da API (`normal`, `instavel`, `lenta`, `parada`, `contingencia`) em vez de `(normal, svc, cor, tMed)`. `IntegraNotasRow.tMedSeconds` vale `null` quando a API não tem o tempo médio.
