---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c853-caff-7000-b580-d318560be919
---

# O novo layout do painel entra no plano como estudo e medição primeiro, em .study/layout.md, sem código até a proposta ser decidida

> Derived from the signed record: this file is a reading of decision 01a1c853-caff-7000-b580-d318560be919 (ADR-17), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c853-caff-7000-b580-d318560be919` and `mnema verify` say what the record holds.

## Decision Outcome

O mantenedor pediu a reconstrução do layout e, desde o início do ciclo, estudo e medição antes de codificar. O painel mudou de escopo desde que foi desenhado: ganhou a camada de detalhe por autorizador, a janela de 6h e vai a 8 documentos com NFCom e NF3e. Uma auditoria da tela atual (mobile, acessibilidade, peso do bundle, desempenho) e uma proposta escrita deixam a escolha com ele antes de mexer em componentes que as PRs #62 e #63 também tocam. Ele escolheu "Estudo do novo layout (Recomendado)".

## Alternatives Considered

Reescrever o layout direto numa PR: conflita com #62/#63 (FilterBar, Header, labels) e decide o desenho sem medição. Deixar o layout fora do ciclo: o painel continuaria desenhado para 6 documentos e sem lugar pensado para o detalhe.
