---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c84b-8ae3-7000-824b-f63be04363ec
---

# O histórico ganha a janela de 6h: o historyPeriodSchema do contracts passa a aceitar '6h' (minor), e o painel oferece 6h, 24h e 72h

> Derived from the signed record: this file is a reading of decision 01a1c84b-8ae3-7000-824b-f63be04363ec (ADR-16), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c84b-8ae3-7000-824b-f63be04363ec` and `mnema verify` say what the record holds.

## Decision Outcome

A janela de 6h tinha saído do painel quando a coleta real rendia um ponto a cada ~3 h, porque mostrava 0 a 2 amostras. Desde a #57 e a #58 a coleta roda a cada 5 min, e 6 h rendem cerca de 72 pontos, o bastante para ver uma instabilidade da manhã que o 24h dilui. Acrescentar um valor ao enum é uma mudança de API pública do @monitor-sefaz/contracts: entra como minor com changeset, porque quem tiver um Record exaustivo sobre HistoryPeriod precisa ganhar a chave nova. O mantenedor escolheu "Sim, adicionar 6h (Recomendado)".

## Alternatives Considered

Corrigir só o comentário que ainda fala da cadência de ~3 h e manter 24h/72h: deixa de usar a resolução que a coleta já tem. Deixar para depois: o painel continuaria com o motivo antigo, que já não vale. Recortar 6h no cliente a partir da série de 24h, sem mexer no contrato: a API e o Worker não aceitariam o período, e o mesmo conceito ficaria definido em dois lugares.
