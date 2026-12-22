---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-3e67-7000-bc1b-76e03f648e5e
---

# O Worker deixa de coletar e só serve a rodada que o collect.yml grava no KV, numa chave só (round:v2), com uma escrita por coleta gravada assim que o status fica pronto

> Derived from the signed record: this file is a reading of decision 01a298f0-3e67-7000-bc1b-76e03f648e5e (ADR-29), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-3e67-7000-bc1b-76e03f648e5e` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #104, #115, #118, #119, #168, #169 (12 a 15/12/2026). No plano Free cada requisição tem 10 ms de CPU e a coleta no Worker levava ~160 ms: a Cloudflare avisou de mais de 1.000 estouros em 24 h (12/12). O free tier dá 1.000 escritas por dia no KV; duas chaves por coleta somavam ~580/dia (aviso de 50% da cota em 13/12), uma chave dá ~290/dia. Resumo, snapshot e histórico compacto vão juntos em round:v2, separados por \n (encodeKvRound/decodeKvRound no contracts); o Worker guarda a rodada 60 s no isolate e responde 503 sem rodada. O painel monta a série no navegador (expandCompactHistory) em vez de pedir ao Worker. A coleta grava o KV logo que o status fica pronto (marca KV_WRITTEN_FILE evita escrita dupla; o passo kv-history virou reserva), e o details.json mantém a última leitura de cada autorizador por até 30 min (readAt) quando a página não carrega. Refina o ADR-11 (o Worker também serve dados) e o formato de armazenamento do ADR-13.

## Alternatives Considered

Coletar no Worker a cada requisição: estoura os 10 ms de CPU. Duas chaves por coleta (latest:v1 e history:v1): metade da cota de escritas; o fallback para elas foi removido na #119. Gravar o KV só no fim da coleta: com o portal nacional lento, o KV ficava ~3 min atrás.
