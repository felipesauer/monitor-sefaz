---
status: accepted
date: 2026-12-22
mnema-decision: 01a29b7e-e82a-7000-8811-7e149e91b3fc
---

# As decisões ficam legíveis em docs/decisoes/ como MADR gerado por mnema export --madr, com um índice em português e um workflow próprio em Node 24 que roda mnema verify e acusa MADR desatualizado; a página do mnema site entra no Pages quando o comando funcionar

> Derived from the signed record: this file is a reading of decision 01a29b7e-e82a-7000-8811-7e149e91b3fc (ADR-58), not the source of truth. Change the decision in the record, never here; `mnema show 01a29b7e-e82a-7000-8811-7e149e91b3fc` and `mnema verify` say what the record holds.

## Decision Outcome

O mnema site, que traria as notas e correções de cada decisão, falha na 0.1.10 (site verifier não buildado). O export MADR funciona hoje e é um formato padrão que o GitHub mostra, mas sai sem as observações posteriores (a ADR-55 aparece com o motivo antigo sobre STF e DOU) e com o esqueleto em inglês; o índice em português explica isso e diz onde estão as notas. O workflow separado em Node 24 é porque o pacote exige Node ^24.15 e o CI principal roda em Node 22. O defeito do site e o pedido das notas no MADR vão como issue para o mnema-work/mnema.

## Alternatives Considered

Só a página, esperando o conserto do mnema site: atrasa as partes que dependem do link (CONTRIBUTING, revisões). Só um índice em português, sem os MADR no repositório: perde o formato padrão e o corpo de cada decisão legível no GitHub.
