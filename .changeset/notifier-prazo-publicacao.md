---
'@monitor-sefaz/notifier': patch
---

Aumenta o prazo de nova tentativa de avisos pendentes de `TECHNICAL_NOTE` e `OFFICIAL_PUBLICATION` para 3 dias em `pendingToRetry`, mantendo os demais eventos em 1 hora. Exporta `PENDING_PUBLICATION_MAX_AGE_MS`.
