---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f1-5170-7000-b7c4-4c554342cd2f
---

# Vulnerabilidades em dependências indiretas são corrigidas por pnpm.overrides (cross-spawn, minimatch, glob, css-what), e atualizações do dependabot que conflitam no lockfile entram agrupadas numa PR própria

> Derived from the signed record: this file is a reading of decision 01a298f1-5170-7000-b7c4-4c554342cd2f (ADR-46), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f1-5170-7000-b7c4-4c554342cd2f` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #117, #150. A #150 corrigiu 11 vulnerabilidades indiretas (1 crítica) e deixou o pnpm audit limpo. A #117 juntou #111, #113 e #114 e consertou a main, que tinha chave duplicada no pnpm-lock.yaml (ERR_PNPM_BROKEN_LOCKFILE) desde o squash da #112 sobre a #110, o que quebrava o --frozen-lockfile do CI. Mesmo padrão do ADR-25 das PRs do dependabot.

## Alternatives Considered

Esperar as dependências diretas subirem: as vulnerabilidades ficavam abertas sem prazo. Mergear as PRs do dependabot uma a uma: conflito e lockfile quebrado no squash.
