---
'@monitor-sefaz/notifier': minor
---

Exporta a regra do resumo diário: `buildDigestEvent` decide se o `DAILY_DIGEST` deve sair e monta o evento, `parseDigestHour` lê `NOTIFY_DIGEST_HOUR` e `utcDate` dá o dia do último envio.
