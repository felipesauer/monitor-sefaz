---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6af-10dc-7000-af6c-1e2ae383f15d
---

# Medições do estudo rodam em workflow disparado à mão no Actions, nunca como processo na máquina do mantenedor

> Derived from the signed record: this file is a reading of decision 01a1c6af-10dc-7000-af6c-1e2ae383f15d (ADR-2), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6af-10dc-7000-af6c-1e2ae383f15d` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha do mantenedor em 2026-11-10: recusou um coletor rodando 7 dias na máquina dele ("Não, se quiser testar dispare ele de forma manual nas actions"). Um job do Actions dura até 6 h, então a amostragem a cada 5 min vira janelas de até ~5h50 por execução, disparadas em horários diferentes, em vez de 7 dias contínuos. Um workflow com `workflow_dispatch` só pode ser disparado se estiver no branch padrão, então o amostrador entra por PR revisada, sem segredos e sem commits (só artefato).

## Alternatives Considered

Processo contínuo de 7 dias na máquina do mantenedor: recusado por ele. Cron agendado do Actions: recusado porque o agendador é best-effort (gap mediano medido de 5,2 h) e não amostraria a cada 5 min. Instrumentar o Worker de produção para amostrar: recusado por misturar estudo com produção e pesar no limite de 10 ms de CPU do plano Free.
