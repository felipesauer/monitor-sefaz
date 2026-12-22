---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-3f0d-7000-a707-6c557cb7930b
---

# O Worker vigia a coleta: 30 min sem rodada nova geram COLLECTION_STALE nos canais do notifier (de novo a cada 6 h) e uma issue no GitHub pelo coleta-parada.yml, com um cron de 3 h no Actions como rede de segurança

> Derived from the signed record: this file is a reading of decision 01a298f0-3f0d-7000-a707-6c557cb7930b (ADR-30), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-3f0d-7000-a707-6c557cb7930b` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #120, #155, #259. A coleta pode parar (token vencido, workflow quebrado, KV falhando) sem ninguém saber. O watchdog lê só a primeira linha da rodada e não guarda estado: cada marco cai numa execução só do cron. Sem nenhum NOTIFY_* configurado o aviso ficava só no log, por isso a #259 faz o Worker despachar o coleta-parada.yml (mesmo token fine-grained do despacho da coleta), que abre a issue com o rótulo coleta-parada atribuída ao dono ou comenta na aberta; o collect.yml fecha a issue quando volta. O cron de 3 h existe porque token vencido também impede o Worker de despachar. A sonda de São Paulo tem a mesma vigia (BRAZIL_PROBE_STALE, estado no notifier).

## Alternatives Considered

Só os canais NOTIFY_*: insuficiente quando nenhum está configurado. Só o Worker despachando: falha justamente quando o token venceu, daí o cron do Actions.
