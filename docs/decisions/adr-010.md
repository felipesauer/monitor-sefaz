---
status: superseded by ADR-21
date: 2026-11-10
mnema-decision: 01a1c6e5-3536-7000-87da-4125c574a808
superseded-by: ADR-21
---

# NF3e e NFCom entram se a amostragem manual mostrar fetch ok em pelo menos 99% das amostras e layout estável

> Derived from the signed record: this file is a reading of decision 01a1c6e5-3536-7000-87da-4125c574a808 (ADR-10), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6e5-3536-7000-87da-4125c574a808` and `mnema verify` say what the record holds.

## Decision Outcome

Critério C4 do plano, aceito pelo mantenedor em 2026-11-10 ("Se funcionar corretamente sim"). A amostragem roda no workflow manual de estudo, em três janelas de até ~5h50 em horários diferentes, nas páginas de disponibilidade do SVRS para NF3e e NFCom, com MDF-e, BP-e e CT-e de controle. Por amostra mede HTTP, tempo, hash da estrutura e o estado de cada webservice.

## Alternatives Considered

Entrar sem amostragem, só com o parse de hoje: recusado, porque uma página nova do SVRS pode ser instável e cada documento soma CPU num cron que já estoura o limite do plano Free.
