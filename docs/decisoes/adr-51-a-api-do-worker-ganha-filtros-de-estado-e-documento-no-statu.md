---
status: accepted
date: 2026-12-21
mnema-decision: 01a29934-f05d-7000-bdcb-3f4d9be2af87
---

# A API do Worker ganha filtros de estado e documento no /status e as rotas /incidents e /news, como propôs o contribuidor na #266, com a CPU medida contra os 10 ms do plano Free e o OpenAPI atualizado

> Derived from the signed record: this file is a reading of decision 01a29934-f05d-7000-bdcb-3f4d9be2af87 (ADR-51), not the source of truth. Change the decision in the record, never here; `mnema show 01a29934-f05d-7000-bdcb-3f4d9be2af87` and `mnema verify` say what the record holds.

## Decision Outcome

Hoje o /status?uf=SP devolve o Brasil inteiro, e não existem rotas para as ocorrências e as notícias. O /mcp, no mesmo Worker, já lê e filtra esses dados, então o custo é conhecido. O contribuidor se ofereceu para fazer.

## Alternatives Considered

Só os filtros do /status, com /incidents e /news servidos apenas pelos JSONs estáticos do Pages: menos superfície, mas a API ficaria incompleta para quem integra. Recusar por ora: o filtro ignorado no /status continua enganando quem chama.
