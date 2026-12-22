---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c865-9733-7000-8e74-4f80d493751b
---

# Layout do painel: proposta C (grade de cards) com o mapa, e os cards agrupados por estado, cada grupo com a bandeira da UF

> Derived from the signed record: this file is a reading of decision 01a1c865-9733-7000-8e74-4f80d493751b (ADR-18), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c865-9733-7000-8e74-4f80d493751b` and `mnema verify` say what the record holds.

## Decision Outcome

O mantenedor viu os três protótipos (https://claude.ai/artifact/QGMfbbLznda94udddHiKi7) com os dados reais e escolheu a proposta C, com o mapa, pedindo que os cards abaixo fiquem agrupados por estado e mostrem a bandeira de cada um. A grade fica e ganha uma seção por UF: a bandeira e o nome do estado no título, o pior estado do grupo, e os cards dos documentos daquela UF. Assim a pergunta "a minha UF está ok?" se resolve rolando até a bandeira, sem filtro nem paginação por serviço. As correções que valem para qualquer layout (CLS das páginas de UF, contraste, gaveta como diálogo acessível, gráfico em SVG próprio, zod fora do cliente) continuam no plano.

## Alternatives Considered

A, matriz UF × documento: era a recomendação do estudo (216 serviços numa tela, queda de autorizador como bloco); o mantenedor preferiu manter os cards. B, autorizador primeiro: casa com o modelo de falha, mas quem chega pela busca pensa em UF. C sem agrupamento: 7 a 9 páginas de cards quase todos verdes. C agrupado por autorizador (a melhoria que o protótipo mostrava): junta as 16 UFs do SVRS num card, mas some com a leitura por estado que o mantenedor pediu. Mapa como aba ou fora: o mantenedor quer o mapa na tela.
