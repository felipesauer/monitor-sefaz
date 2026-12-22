---
status: accepted
date: 2026-12-21
mnema-decision: 01a2993e-a2db-7000-ba02-fefef8dc93d5
---

# Webhook por inscrição (proposta da #266) fica para depois de medir a demanda: por ora o monitor não guarda URL de webhook de terceiros e documenta na aba Integrações as alternativas, inclusive o notifier para Teams e Google Chat

> Derived from the signed record: this file is a reading of decision 01a2993e-a2db-7000-ba02-fefef8dc93d5 (ADR-52), not the source of truth. Change the decision in the record, never here; `mnema show 01a2993e-a2db-7000-ba02-fefef8dc93d5` and `mnema verify` say what the record holds.

## Decision Outcome

Pelo estudo de 21/12/2026, o desenho do Web Push caberia, mas a URL de webhook é um segredo de verdade. Ela fica legível no runner do Actions mesmo cifrada no KV. Sem confirmação por código, qualquer um cadastra a URL de outra pessoa, e cancelar exige um token de gerência. A coleta já gasta ~290 das 1000 escritas/dia do KV Free, e a entrega leria todas as inscrições a cada rodada com evento. O perfil que mais ganharia (a software house, com webhook HMAC) não é atendido pela lista Slack/Discord/Teams/Google Chat. A única lacuna real hoje é Teams e Google Chat sem fork. Não há dado de uso nem do Web Push. Se a demanda aparecer, o webhook volta à mesa já com índice por assunto no KV.

## Alternatives Considered

Recusar de vez e só documentar: deixaria Teams e Google Chat sem caminho e sem dado para rever a decisão. Aceitar com salvaguardas (lista fechada de hosts, confirmação por código, URL cifrada, token de cancelamento, índice por assunto, aviso de privacidade): custo alto e risco de médio a alto (segredo no runner, spam, LGPD) para uma demanda que ninguém mediu.
