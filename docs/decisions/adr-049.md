---
status: accepted
date: 2026-12-21
mnema-decision: 01a29928-2dc9-7000-851f-e4f045ce80d0
supersedes: ADR-39
---

# O news.json passa a ter teto de 200 itens, com as 10 mais recentes garantidas por categoria e fonte (não só por categoria), e o resto do ADR-39 continua igual

> Derived from the signed record: this file is a reading of decision 01a29928-2dc9-7000-851f-e4f045ce80d0 (ADR-49), not the source of truth. Change the decision in the record, never here; `mnema show 01a29928-2dc9-7000-851f-e4f045ce80d0` and `mnema verify` say what the record holds.

## Decision Outcome

Correção da revisão da #267 (épico #264, commit 8b349654). A área do BP-e trouxe fontes novas que dividem categoria com as antigas: os atos de RFB/CGIBS e os Ajustes SINIEF estão na mesma categoria. Na comparação com o news.json real, o teto de 150 com reserva só por categoria perdia 36 itens, inclusive todos os Ajustes SINIEF. Subir o teto para 200 ainda perdia 10. Com a reserva por `${category}|${source}`, nenhum item se perdeu: 200 itens, 10 Ajustes e 10 atos RFB/CGIBS, 111 KB. O resto do ADR-39 continua valendo: contingência calculada no navegador, news.json gerado no collect.yml no máximo de hora em hora, deduplicação, continue-on-error e OFFICIAL_PUBLICATION semeando na primeira leitura.

## Alternatives Considered

Só subir o teto para 200 e manter a reserva por categoria: na medição, ainda perdia 10 Ajustes SINIEF. Manter 150 por categoria (ADR-39): perdia 36 itens. Um teto sem limite: o arquivo cresce sem freio e pesa na página de Notícias.
