---
'@monitor-sefaz/contracts': patch
---

`pushSubscriptionSchema` valida melhor as chaves da assinatura de avisos no navegador: `p256dh` tem de ser um ponto P-256 de 65 bytes e `auth`, 16 bytes, os dois em base64url, como o navegador entrega. Uma assinatura vinda de `PushSubscription.toJSON()` continua aceita.
