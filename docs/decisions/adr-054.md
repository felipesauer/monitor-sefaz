---
status: accepted
date: 2026-12-21
mnema-decision: 01a299ae-4447-7000-9374-3efc292cc40c
---

# Na leitura do PDF das NTs, erro de rede (timeout, conexão recusada ou inalcançável) não gasta tentativa: só conta para o limite de 5 quando o portal responde e o PDF não serve

> Derived from the signed record: this file is a reading of decision 01a299ae-4447-7000-9374-3efc292cc40c (ADR-54), not the source of truth. Change the decision in the record, never here; `mnema show 01a299ae-4447-7000-9374-3efc292cc40c` and `mnema verify` say what the record holds.

## Decision Outcome

Os hosts federais (portal do CT-e, portal da NF-e, Receita) dão timeout a partir do runner do GitHub Actions de forma recorrente: em 21/12/2026 falharam em 2 das 3 atualizações de notícias, enquanto do Brasil respondem em menos de 1 s. O MAX_NOTE_ATTEMPTS existe para tirar da fila um link quebrado ou um PDF que o leitor não entende; com o timeout contando, as 6 NTs do BP-e esgotariam as tentativas sem nenhum PDF ruim e nunca teriam cronograma. O freio de 3 falhas seguidas por rodada continua valendo, então o portal fora do ar não faz a coleta insistir.

## Alternatives Considered

Só esperar: cada NT tem 4 tentativas e o portal passa em cerca de 1 de 3 rodadas, então alguma pode esgotar à toa. Ler os PDFs pela rota /pdf do Worker: mudança maior, e alguns servidores do governo também recusam IPs da Cloudflare.
