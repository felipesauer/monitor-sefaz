---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-3fc4-7000-b333-1e8fbc86d51e
---

# A latência exibida vem de São Paulo: um Worker de sonda separado (monitor-sefaz-probe, placement gcp:southamerica-east1) manda um ClientHello TLS montado à mão por TCP; os EUA ficam como reserva e quem só aceita TCP recebe valor estimado

> Derived from the signed record: this file is a reading of decision 01a298f0-3fc4-7000-b333-1e8fbc86d51e (ADR-32), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-3fc4-7000-b333-1e8fbc86d51e` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #141, #143, #144, #145, #147, #152, #154, #157, #159, #167, #173. O Actions roda nos EUA e o número incluía a ida até lá. Worker à parte para não mudar a região do Worker principal. O ClientHello à mão mede até o 1º byte (ServerHello ou alerta) porque o TLS nativo da Cloudflare não confia na raiz ICP-Brasil e recusa cifras antigas (só 15 de 40 respondiam), e o HEAD / somava o tempo da aplicação. Desiste em 3 s de quem não abre TCP, espera 8 s pela resposta e mede de novo uma vez quem esgotou (#173). Cards mostram a mediana da última hora (latencyFrom sao-paulo), com gráfico de 24 h; para os servidores que só aceitam TCP, estimativa = connectMs × razão mediana, exigindo 5 hosts com as duas medidas, marcada "(estimado)". Campos novos opcionais no contracts.

## Alternatives Considered

Durable Object com locationHint sam (#141): rodou em Atlanta e o TLS dava 0 ms; removido na migração v2. fetch/TLS nativo do Worker (#143): recusado pela ICP-Brasil e por cifras antigas. HEAD / (#143): somava o tempo da aplicação.
