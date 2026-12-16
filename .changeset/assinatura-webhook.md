---
'@monitor-sefaz/notifier': minor
---

Webhook genérico assinado: com `NOTIFY_WEBHOOK_SECRET`, cada envio leva os headers `X-Monitor-Sefaz-Timestamp` e `X-Monitor-Sefaz-Signature` (HMAC-SHA256 de `timestamp.corpo`). Novas funções `verifyWebhookSignature` e `signWebhookBody` para quem recebe.
