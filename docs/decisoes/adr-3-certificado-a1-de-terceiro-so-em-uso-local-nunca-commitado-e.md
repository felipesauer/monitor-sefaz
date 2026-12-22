---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6af-115e-7000-bb62-7a1d7d3d3f28
---

# Certificado A1 de terceiro só em uso local: nunca commitado, enviado a serviço externo ou posto em segredo de CI

> Derived from the signed record: this file is a reading of decision 01a1c6af-115e-7000-bb62-7a1d7d3d3f28 (ADR-3), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6af-115e-7000-bb62-7a1d7d3d3f28` and `mnema verify` say what the record holds.

## Decision Outcome

Condição do mantenedor em 2026-11-10 ao autorizar o certificado de um terceiro para o diagnóstico SOAP (M7): "deve ser de grande importância não vazar ele, não comitar, não fazer nada que comprometa ele na internet". Ele é lido só pelo caminho no `.env` (ignorado pelo git) e pela passphrase em variável de ambiente; nada dele vai para logs, artefatos, o registro mnema, PRs ou secrets do GitHub/Cloudflare. As saídas da M7 registram só cStat e HTTP por URL. Em 2026-11-10 o certificado configurado está vencido (17/09/2026) e é e-CPF, então a M7 espera um certificado válido.

## Alternatives Considered

Rodar a M7 num workflow do Actions com o certificado como secret: recusado, porque põe o certificado de um terceiro na infraestrutura do GitHub, contra a condição do mantenedor.
