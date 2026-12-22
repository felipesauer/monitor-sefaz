---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f1-50c1-7000-ab23-e62dfe8a6410
---

# A home é montada para o celular: código por página, histórico compacto em arquivo próprio (history-compact.json), validação sem Zod pela entrada @monitor-sefaz/contracts/lite e hidratação em fatias por Suspense

> Derived from the signed record: this file is a reading of decision 01a298f1-50c1-7000-ab23-e62dfe8a6410 (ADR-44), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f1-50c1-7000-ab23-e62dfe8a6410` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #161, #162, #164, #165, #171, #172, #175, #177, #244, #256. O Total Blocking Time da home chegou a 2,5 s e a nota oscilava entre 59 e 82. Minigráficos com no máximo 48 pontos (geravam 736 KB de HTML); estados abaixo dos 3 primeiros montados por useNearViewport; import() por página com modulepreload; o site só cai no history.json de ~3 MB se o compacto (72 h) não existir; a home confere status, resumo e NTs campo a campo (homeShapes.ts) e o Zod fica num chunk carregado sob demanda. O esqueleto anima só a opacidade (#244) e cabeçalho e números hidratam antes de mapa, ocorrências, estados e rodapé (#256).

## Alternatives Considered

Validar a home com o Zod completo: peso no carregamento. Ler o history.json inteiro nos minigráficos: ~3 MB. Animar background-position no esqueleto: repintura de 100+ cartões na thread principal.
