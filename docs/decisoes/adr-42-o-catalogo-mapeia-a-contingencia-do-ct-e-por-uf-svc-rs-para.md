---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-fccc-7000-92c4-4ade0d704bb7
---

# O catálogo mapeia a contingência do CT-e por UF (SVC-RS para AP, MS, MT, PE, RR e SP; SVC-SP para as outras 21), com um teste que impede um estado de cair num SVC na mesma infraestrutura do seu autorizador

> Derived from the signed record: this file is a reading of decision 01a298f0-fccc-7000-92c4-4ade0d704bb7 (ADR-42), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-fccc-7000-92c4-4ade0d704bb7` and `mnema verify` say what the record holds.

## Decision Outcome

PR #233. O site dizia que o monitor não mapeava qual SVC atende cada UF no CT-e. Fontes conferidas em 16/12/2026: guia de webservices do CT-e da FlexDocs, artigo da NS Tecnologia e a Receita Estadual do RS (quem usa o SVRS vai para o SVC-SP). Nenhuma é fonte oficial primária: se aparecer a tabela oficial, ela prevalece. A página mostra o tpEmis 7 ou 8.

## Alternatives Considered

Não mapear (estado anterior): a aba Contingência não dizia para onde ir. Esperar uma tabela oficial UF a UF: não há uma publicada.
