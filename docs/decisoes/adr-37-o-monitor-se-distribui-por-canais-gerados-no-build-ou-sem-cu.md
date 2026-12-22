---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-a888-7000-9a32-d511983abc8d
---

# O monitor se distribui por canais gerados no build ou sem custo de runtime: RSS geral e por UF, selo SVG servido pelo Worker, OpenAPI 3.1 estático, quadro embed.html, llms.txt, calendário .ics da manutenção do SVRS, o CLI @monitor-sefaz/cli e a aba Integrações

> Derived from the signed record: this file is a reading of decision 01a298f0-a888-7000-9a32-d511983abc8d (ADR-37), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-a888-7000-9a32-d511983abc8d` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #121, #123, #126, #127, #129, #130, #188, #193, #194, #232, #236. O RSS tem uma entrada por autorizador e documento, com guid fixo pelo início da ocorrência, e o feed por UF inclui as quedas de autorizadores compartilhados. O OpenAPI sai de z.toJSONSchema sobre os schemas do contracts, para não descolar da API. O embed.html é sem React e noindex. O selo SVG (/api/v1/badge/MT.svg) sai da rodada do KV com Cache-Control de 300 s, sem depender do shields.io para desenhar (o endpoint shields continua). llms.txt e llms-full.txt saem do sitemap e dos metadados do prerender. O .ics marca os domingos 7h–9h com DTSTAMP fixo. O CLI lê o mesmo status.json do site e sai com 0/2/1; o watch vigia um documento com --until-ok e --max-wait.

## Alternatives Considered

Depender só do shields.io para o selo: terceiro busca e desenha. Gerar RSS/selo por requisição no Worker: custo de CPU no free tier.
