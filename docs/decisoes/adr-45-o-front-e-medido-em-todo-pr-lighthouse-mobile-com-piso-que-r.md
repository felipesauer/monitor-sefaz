---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f1-5118-7000-98fa-39decb1260d8
---

# O front é medido em todo PR: Lighthouse mobile com piso que reprova (acessibilidade e SEO 95, boas práticas 90; desempenho só avisa) e testes no navegador com Playwright sobre o site buildado

> Derived from the signed record: this file is a reading of decision 01a298f1-5118-7000-98fa-39decb1260d8 (ADR-45), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f1-5118-7000-98fa-39decb1260d8` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #132, #142, #151, #160, #174. Lighthouse na home, /sefaz-mt/ e /ocorrencias/, duas rodadas pela mediana, com o detalhe do que pesa e de onde vem o salto de layout. Playwright em Chrome de desktop e de celular, com status.json de fixture, reprova com qualquer erro de JavaScript não tratado (e2e.yml).

## Alternatives Considered

Desempenho como critério que reprova: a nota oscila demais entre rodadas no runner. Testar só com Vitest/jsdom: não pega erro de navegador nem layout.
