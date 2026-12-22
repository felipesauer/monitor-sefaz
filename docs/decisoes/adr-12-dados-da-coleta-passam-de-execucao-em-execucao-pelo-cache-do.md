---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c74a-9113-7000-81b2-549e513b5d3f
---

# Dados da coleta passam de execução em execução pelo cache do Actions, e o agendamento fica num workflow à parte, sem commit de dados

> Derived from the signed record: this file is a reading of decision 01a1c74a-9113-7000-81b2-549e513b5d3f (ADR-12), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c74a-9113-7000-81b2-549e513b5d3f` and `mnema verify` say what the record holds.

## Decision Outcome

Implementação da ADR-11 (dados fora do git). Sem commit de dados, o estado de uma coleta para a seguinte (history.json, technical-notes.json, notifier-state.json) precisa vir de outro lugar. O Pages serve os JSONs atrás de CDN com cache de até 10 min; a 5 min de cadência, baixar o history.json do site pode trazer uma versão de duas rodadas atrás e apagar pontos. Por isso cada execução restaura o estado do cache do Actions (chave por run, restore-keys pelo prefixo, a mais recente vence) e só usa o site, com cache-busting, quando o cache está vazio. A concorrência `collect` serializa as execuções, e o deploy do Pages vira um workflow reutilizável que recebe os dados como artefato da própria execução. O GitHub desliga workflows com `schedule` em repositório público depois de 60 dias sem atividade, e os commits de dados eram a atividade do repositório; por isso o collect.yml fica só com workflow_dispatch, e o agendamento de hora em hora (rede de segurança do despachante) vai para um workflow mínimo que só o dispara. Se a inatividade o desligar, perde-se a rede, não a coleta.

## Alternatives Considered

Baixar o estado do site publicado a cada execução: recusado como caminho principal pelo cache de CDN do Pages (até 10 min), que perderia pontos a 5 min de cadência; fica só como reserva. Commitar os dados num branch separado: recusado pela ADR-11. Manter o `schedule` no próprio collect.yml: recusado, porque a inatividade de 60 dias desligaria o workflow inteiro, e com ele o despacho manual. Chamar o collect.yml via workflow_call a partir do agendado: recusado pelo risco de as duas concorrências `collect` (chamador e chamado) travarem uma à outra; disparar com `gh workflow run` não tem esse problema.
