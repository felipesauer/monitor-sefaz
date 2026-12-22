---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6e5-2e62-7000-abdb-4cbaab4367af
---

# Migrar para zod 4 numa PR própria, com bump do @monitor-sefaz/contracts, depois de medir o esforço

> Derived from the signed record: this file is a reading of decision 01a1c6e5-2e62-7000-abdb-4cbaab4367af (ADR-7), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6e5-2e62-7000-abdb-4cbaab4367af` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha do mantenedor em 2026-11-10 (opção a). Os 3 alertas high do zod (GHSA-mrhx-c7xc-m3w5, DoS em coleções grandes com restrição) só têm correção a partir do zod 4.6.6, e o projeto usa zod 3.25.76 em contracts e api. O @monitor-sefaz/contracts exporta esquemas zod, então a migração muda API pública e sai com changeset; antes, uma medição em worktree descartável (M12) conta os erros de tipo e testes que a troca causa.

## Alternatives Considered

Dispensar os 3 alertas com justificativa de vetor inalcançável (na API o zod só valida as query strings escalares env e period, e no resto dados próprios): recusado pelo mantenedor; os alertas ficariam visíveis num repositório público e a dívida do major cresceria.
