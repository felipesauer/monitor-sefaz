---
'@monitor-sefaz/core': minor
---

- `createHttpSefazMsFetcher` tenta a página da SEFAZ-MS mais uma vez quando ela falha: a NF3e de MS não tem outra fonte, e ficava sem leitura na rodada.
- No `collectWithDiagnostics`, a fonte que falhou inteira traz o motivo em `error`.
