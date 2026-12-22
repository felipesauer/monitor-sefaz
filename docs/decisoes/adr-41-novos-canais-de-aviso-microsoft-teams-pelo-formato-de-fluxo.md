---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-fc7a-7000-ae90-6f34252801c6
---

# Novos canais de aviso: Microsoft Teams pelo formato de fluxo do Workflows (Adaptive Card 1.4), Google Chat e assinatura HMAC-SHA256 opcional no webhook genérico

> Derived from the signed record: this file is a reading of decision 01a298f0-fc7a-7000-ae90-6f34252801c6 (ADR-41), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-fc7a-7000-ae90-6f34252801c6` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #187, #192. A Microsoft aposentou os Incoming Webhooks do Office 365, então o Teams usa o Workflows. O HMAC assina timestamp.corpo com crypto.subtle (roda em Node e no Worker), envia X-Monitor-Sefaz-Timestamp e X-Monitor-Sefaz-Signature, expõe verifyWebhookSignature e recusa timestamps com mais de 5 min; sem o secret nada muda para quem já usa.

## Alternatives Considered

Incoming Webhook do Office 365: aposentado pela Microsoft. HMAC obrigatório: quebraria quem já recebe o webhook.
