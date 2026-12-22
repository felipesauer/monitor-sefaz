---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-a825-7000-9f0b-d4d6f5e7fc03
---

# Avisos no navegador por Web Push: a assinatura (por UF e por assunto: NT, NFSE) fica no KV, o envio sai do passo da coleta com web-push, e o par VAPID é gerado e guardado no KV em vez de configurado à mão

> Derived from the signed record: this file is a reading of decision 01a298f0-a825-7000-9f0b-d4d6f5e7fc03 (ADR-36), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-a825-7000-9f0b-d4d6f5e7fc03` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #140, #148, #245, #251. O aviso chega com o site fechado e sem custo de CPU no Worker, que só guarda a assinatura (push:sub:<sha-256 do endpoint>), aceita só endpoints de serviços de push de navegador, corpo de até 4 KB e 10 cadastros/min por IP, e não regrava o que não mudou (cota de escritas). O envio roda no collect.yml (TTL 1 h) e apaga assinaturas com 404/410; leitura com ERROR não avisa. O par VAPID só nasce se o KV não tiver um válido, para não invalidar assinaturas; variáveis de ambiente têm precedência; o Worker entrega só a chave pública em GET /push/key. PUSH_TOPICS ganhou NT e NFSE além das UFs.

## Alternatives Considered

Enviar pelo Worker: custo de CPU e de escritas no free tier. Exigir chaves VAPID configuradas à mão (#140): barreira para quem faz fork; trocada pela geração no KV na #148.
