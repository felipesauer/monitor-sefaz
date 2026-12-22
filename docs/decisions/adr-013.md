---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c767-a323-7000-a639-0dbfc9567185
---

# O histórico compacto ganha um store único no contracts, e a rota pública /collect do Worker passa a responder 410

> Derived from the signed record: this file is a reading of decision 01a1c767-a323-7000-a639-0dbfc9567185 (ADR-13), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c767-a323-7000-a639-0dbfc9567185` and `mnema verify` say what the record holds.

## Decision Outcome

Implementação da ADR-11. Com a coleta no Actions, o histórico de 72 h passa a ter dois lados: o Worker o lê (rotas /history) e o Actions o grava pela API REST do Cloudflare. Para que os dois usem a mesma chave, o mesmo passo de 5 min e a mesma poda de 72 h, o store sai do Worker e vai para o @monitor-sefaz/contracts como CompactHistoryStore, sobre uma interface mínima chave → texto (TextStore). O Worker a implementa com o binding do KV e o collector com fetch à API REST. A rota /collect, que gravava uma rodada sob demanda, passa a responder 410: dois escritores no mesmo blob do KV, sem trava, perderiam rodadas um do outro (cada um lê, acrescenta e grava o blob inteiro).

## Alternatives Considered

Copiar as constantes e a lógica para o collector: recusado, porque a chave ou a retenção divergiriam em silêncio entre quem grava e quem lê. Manter a /collect gravando: recusado pela perda de rodadas com dois escritores. Transformar a /collect num despacho público do Actions: recusado, porque qualquer um poderia disparar execuções do repositório.
