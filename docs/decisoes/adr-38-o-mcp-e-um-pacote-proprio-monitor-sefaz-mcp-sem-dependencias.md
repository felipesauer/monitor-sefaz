---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-a8df-7000-9822-ea16b554c068
---

# O MCP é um pacote próprio (@monitor-sefaz/mcp), sem dependências e só de leitura, que implementa o protocolo à mão, com stdio pelo npm e POST /mcp sem sessão no Worker, conferido depois de cada deploy

> Derived from the signed record: this file is a reading of decision 01a298f0-a8df-7000-9822-ea16b554c068 (ADR-38), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-a8df-7000-9822-ea16b554c068` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #191, #203, #229. Assistentes (Claude, ChatGPT, Cursor) respondem "a SEFAZ-MT está no ar?" com os dados do monitor. Quatro ferramentas (get_sefaz_status, list_sefaz_incidents, list_sefaz_news, get_svrs_maintenance); só initialize, tools/list, tools/call e ping, nas versões 2024-11-05 a 2025-11-25, sem SSE. O status HTTP sai da rodada do KV; ocorrências e notícias vêm do site com cache de 1 min no isolate. O deploy-worker.yml chama o Worker publicado (/status, selo e /mcp com as 4 ferramentas) e fica vermelho se falhar. openapi.json descreve POST /mcp.

## Alternatives Considered

Usar o SDK oficial de MCP: não declarado nas PRs; o pacote foi feito sem dependências para caber no Worker. Transporte com sessão/SSE: não cabe no modelo sem estado do Worker Free.
