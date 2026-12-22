---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-4018-7000-8ed5-3e7d338879b9
---

# Os servidores que recusam IPs da Cloudflare são medidos por sondas Globalping no Brasil, em rodízio e com teto de 12 testes por rodada, caindo para ping TCP quando pedem certificado de cliente e para a estimativa pela conexão quando a API falha

> Derived from the signed record: this file is a reading of decision 01a298f0-4018-7000-8ed5-3e7d338879b9 (ADR-33), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-4018-7000-8ed5-3e7d338879b9` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #237, #239, #243. A sonda de São Paulo não alcança uns 25 servidores (MS, www.sefaz.mt, sefazvirtual, AM, GO), que ficavam estimados ou sem resposta. A Globalping faz HEAD HTTPS e devolve TCP+TLS (publicado como a soma, marcado "(Globalping)"). Teto de 12 por rodada para ficar abaixo dos 250 testes/h sem conta; GLOBALPING_TOKEN opcional sobe o limite, GLOBALPING=off desliga. Rodízio: nunca medidos primeiro, depois os mais antigos; cada medida vale 30 min em globalping-memory.json, restaurado do site com cache vazio. Quem corta o TLS da sonda vai para ping TCP na 443 por 1 dia, com o 1º byte estimado por proporção. 429, 403 ou 60 s sem resultado encerram os pedidos da rodada.

## Alternatives Considered

Não declarado nas PRs por que a Globalping e não outro serviço. Sempre os 12 primeiros em ordem alfabética (antes da #239): metade dos servidores nunca era medida.
