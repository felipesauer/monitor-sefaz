---
'@monitor-sefaz/notifier': minor
---

O aviso que um canal não recebeu pode ser tentado de novo na rodada seguinte, só nele: o `notify` devolve `undelivered` (o evento e os nomes dos canais) e aceita essa lista como segundo argumento, dentro do mesmo teto de tempo. O `pendingToRetry` descarta o que já não vale ou passou de 1 hora.
