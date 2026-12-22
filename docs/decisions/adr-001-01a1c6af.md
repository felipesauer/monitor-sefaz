---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6af-0f6d-7000-930e-569282d0034f
---

# Adotar react 19 e lucide-react 1.x em PRs próprias que substituem as do dependabot

> Derived from the signed record: this file is a reading of decision 01a1c6af-0f6d-7000-930e-569282d0034f (ADR-1), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6af-0f6d-7000-930e-569282d0034f` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha do mantenedor em 2026-11-10 ("Adotar react 19 e lucide 1.x"). Testado em worktree em 2026-10-21: o lucide 1.x quebra só o ícone de marca `Github` do Footer.tsx, que vira SVG inline; a PR #40 do react nasce quebrada porque o dependabot não sobe react-dom nem @types/react-dom junto, e com os quatro pacotes alinhados em 19.3.x typecheck, lint, os testes de web e o build com pré-render passam. A PR do react leva um teste de fumaça do LatencyChart (recharts), que não tem teste no repositório.

## Alternatives Considered

Segurar com `ignore` de major no dependabot.yml para react, react-dom, @types/react e @types/react-dom: recusado, porque o custo de adotar é pequeno e já medido, e segurar só acumula a dívida. Mergear as PRs #39 e #40 como estão: impossível, o CI delas falha.
