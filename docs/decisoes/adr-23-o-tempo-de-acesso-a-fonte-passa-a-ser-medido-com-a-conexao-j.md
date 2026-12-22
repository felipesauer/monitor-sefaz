---
status: accepted
date: 2026-11-11
mnema-decision: 01a1cbd7-59d4-7000-8cba-890599d8c9be
---

# O tempo de acesso à fonte passa a ser medido com a conexão já aberta, para refletir a fonte e não a distância do runner

> Derived from the signed record: this file is a reading of decision 01a1cbd7-59d4-7000-8cba-890599d8c9be (ADR-23), not the source of truth. Change the decision in the record, never here; `mnema show 01a1cbd7-59d4-7000-8cba-890599d8c9be` and `mnema verify` say what the record holds.

## Decision Outcome

O latencyMs do histórico (~2,5 s na NF-e) é o tempo de baixar a página pública de disponibilidade a partir do GitHub Actions, nos EUA, com a conexão aberta do zero a cada rodada (DNS, TCP, TLS e o redirecionamento de cookie da Receita, cada um com ~150–200 ms de ida e volta). Daqui do Brasil a mesma página leva ~0,5 s. O número media mais a distância do runner do que a saúde da fonte. Passa a ser medida a resposta da página com a conexão já estabelecida: o número fica perto do que a fonte de fato demora, e os picos de lentidão continuam aparecendo. O mantenedor escolheu "Medir com a conexão aberta (Recomendado)".

## Alternatives Considered

Manter a medida e só explicar no site que é tomada de fora do Brasil: o número continuaria dominado pela geografia. Fazer as duas coisas: o mantenedor preferiu só a medida nova. Medir de uma borda no Brasil (Worker do Cloudflare): o cron do Worker não garante a região de execução e foi justamente o que saiu do Worker por limite de CPU (ADR-11). Deixar como está: o histórico seguiria mostrando ~2,5 s que não são da SEFAZ.
