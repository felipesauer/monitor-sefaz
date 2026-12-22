---
status: accepted
date: 2026-12-07
mnema-decision: 01a250f1-f7c1-7000-8b0d-31349943ce2f
---

# As cinco PRs abertas do dependabot (#89, #90, #91, #94, #97) entram juntas numa PR própria, com o ioredis-mock 9 e a correção da regra nova do @eslint/js 10

> Derived from the signed record: this file is a reading of decision 01a250f1-f7c1-7000-8b0d-31349943ce2f (ADR-25), not the source of truth. Change the decision in the record, never here; `mnema show 01a250f1-f7c1-7000-8b0d-31349943ce2f` and `mnema verify` say what the record holds.

## Decision Outcome

As cinco mexem no mesmo pnpm-lock.yaml, e com merge só squash cada merge deixaria as outras em conflito, à espera do rebase do dependabot. Duas vinham vermelhas por motivos pequenos: o @eslint/js 10 liga a no-useless-assignment, que apontava um valor inicial nunca lido no HybridCollector, e o ioredis 6 quebra o ioredis-mock 8.13 (o 9.0.0 aceita ioredis ^5 || ^6). Numa PR só, os quatro checks rodam uma vez sobre o conjunto que vai para a main. É o mesmo caminho da ADR-1 (react/lucide).

## Alternatives Considered

Mesclar uma a uma: cada merge quebra o lockfile das restantes e o CI roda cinco vezes. Fechar a #90 e a #91 e ignorar esses majors: adia o problema sem ganho, já que as duas correções são de uma linha cada. Fixar o ioredis em 5: fica preso a uma versão que o mock novo já não exige.
