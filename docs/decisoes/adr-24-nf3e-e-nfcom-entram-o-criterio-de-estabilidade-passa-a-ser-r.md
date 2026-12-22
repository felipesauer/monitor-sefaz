---
status: accepted
date: 2026-11-11
mnema-decision: 01a1cc02-9b80-7000-9dcd-49ec7ba80a8a
supersedes: ADR-21
---

# NF3e e NFCom entram: o critério de estabilidade passa a ser relativo às páginas do SVRS já em produção, descontando quedas do portal inteiro

> Derived from the signed record: this file is a reading of decision 01a1cc02-9b80-7000-9dcd-49ec7ba80a8a (ADR-24), not the source of truth. Change the decision in the record, never here; `mnema show 01a1cc02-9b80-7000-9dcd-49ec7ba80a8a` and `mnema verify` say what the record holds.

## Decision Outcome

A janela 3 da amostragem (11/11, 13:17–18:57 UTC) pegou uma instabilidade do portal do SVRS entre 16:42 e 18:52 UTC: 61 timeouts, 6 respostas 503, 5 respostas 404 e 4 ECONNRESET, que atingiram todas as páginas na mesma rodada, inclusive MDF-e, BP-e e CT-e, que já estão em produção. Somando as três janelas, ninguém passa nos 98% da ADR-21 (NF3e 90,7%, NFCom 92,2%, MDF-e 91,2%). Fora das rodadas em que o portal inteiro caiu, a NFCom fica em 98,9%, o NF3e em 97,2% e o MDF-e em 97,8%. As falhas que sobram caem na mesma instabilidade e também atingem o controle. As páginas novas se comportam como as do SVRS que o monitor já usa, e o critério absoluto media a saúde do portal, não a das páginas novas. O mantenedor escolheu "Entram os dois (Recomendado)".

## Alternatives Considered

Só a NFCom entra (98,9% fora das quedas, e o IntegraNotas como segunda fonte), com o NF3e esperando nova rodada: deixaria fora uma página tão estável quanto o MDF-e por uma instabilidade do portal. Nenhum entra e repete as três janelas: o resultado depende de o portal não cair na janela, e não da página nova.
