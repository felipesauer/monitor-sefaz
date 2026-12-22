---
status: superseded by ADR-24
date: 2026-11-11
mnema-decision: 01a1c8b7-3c72-7000-9743-a73af62ee152
supersedes: ADR-10
superseded-by: ADR-24
---

# NF3e e NFCom entram com fetch ok em pelo menos 98% somando as três janelas de amostragem e layout estável

> Derived from the signed record: this file is a reading of decision 01a1c8b7-3c72-7000-9743-a73af62ee152 (ADR-21), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c8b7-3c72-7000-9743-a73af62ee152` and `mnema verify` say what the record holds.

## Decision Outcome

A janela 1 da amostragem deu 98,2% para o NF3e por um único timeout de conexão (UND_ERR_CONNECT_TIMEOUT às 22:10). Com 55 amostras por janela, uma falha isolada já derruba o documento abaixo de 99%, um corte mais sensível ao acaso da rede do runner do que à estabilidade da fonte. O mantenedor escolheu baixar o critério para 98%. O layout estável continua exigido, porque uma mudança no HTML da página do SVRS quebraria o parser.

## Alternatives Considered

Manter 99% e deixar o NF3e fora, reamostrando na semana seguinte: atrasa um documento cuja fonte está estável por causa de um timeout. Entrar como experimental com selo no painel: cria um estado intermediário a manter na interface e no README.
