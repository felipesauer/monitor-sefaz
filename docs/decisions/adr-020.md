---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c8b7-3c1b-7000-a027-87dcfa927567
---

# O cabeçalho perde os três modos de layout; os números do modo métricas vão para o banner e o modo Operação vira o endereço #tv

> Derived from the signed record: this file is a reading of decision 01a1c8b7-3c1b-7000-a027-87dcfa927567 (ADR-20), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c8b7-3c1b-7000-a027-87dcfa927567` and `mnema verify` say what the record holds.

## Decision Outcome

Os modos Operação, Painel e Painel + métricas mudavam pouco entre si (escondiam o mapa e os filtros ou mostravam os SummaryCards) e não ficavam na URL. No layout novo (ADR-18, ADR-19), o banner e o "Brasil agora" já fazem o resumo. A disponibilidade e a latência média do modo métricas passam para o banner. A visão para tela de NOC fica num endereço próprio, #tv, que se compartilha e não precisa de seletor: tela cheia, sem rodapé nem blocos de leitura, atualizando sozinha. O mantenedor escolheu "Tirar os três (Recomendado)".

## Alternatives Considered

Tirar sem modo TV: perde o uso em tela de NOC. Manter como está: um seletor que muda pouco ocupa o cabeçalho e não sobrevive a recarregar a página.
