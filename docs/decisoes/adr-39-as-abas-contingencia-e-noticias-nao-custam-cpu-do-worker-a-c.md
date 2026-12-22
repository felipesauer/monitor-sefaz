---
status: superseded by ADR-49
date: 2026-12-21
mnema-decision: 01a298f0-fbd1-7000-881f-379a53d154c8
superseded-by: ADR-49
---

# As abas Contingência e Notícias não custam CPU do Worker: a contingência é calculada no navegador e o news.json sai de um passo do collect.yml no máximo de hora em hora, com teto de 150 itens e as 10 mais recentes garantidas por categoria

> Derived from the signed record: this file is a reading of decision 01a298f0-fbd1-7000-881f-379a53d154c8 (ADR-39), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-fbd1-7000-881f-379a53d154c8` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #106, #189, #217, #231. A contingência usa o que o site já baixa (status, histórico, details.json e catálogo). O feed junta NTs, Informes Técnicos, Ajustes SINIEF e o RSS da Receita filtrado por termos de DF-e, sem duplicar link nem título (a deduplicação por título considera o documento); uma fonte que falha não derruba as outras e o passo tem continue-on-error. Como as NTs ocupavam os 150 itens e os Ajustes nunca entravam, capFeed guarda as 10 mais recentes de cada categoria (#231). OFFICIAL_PUBLICATION (Ajuste SINIEF e Informe Técnico novos) segue o padrão do ADR-28: a primeira leitura de uma categoria só semeia, e mais de 5 itens novos de uma vez são tratados como mudança na fonte e não avisam.

## Alternatives Considered

Calcular no Worker: custo de CPU no free tier. Teto único sem reserva por categoria (antes da #231): as NTs expulsavam as outras categorias.
