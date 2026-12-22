---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-3f69-7000-b2c6-18d1521151e5
---

# A latência passa a ser medida no servidor de cada autorizador: handshake TLS com o TCP já aberto, mediana da última hora, depois da coleta; a latência da página da fonte fica como reserva

> Derived from the signed record: this file is a reading of decision 01a298f0-3f69-7000-b2c6-18d1521151e5 (ADR-31), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-3f69-7000-b2c6-18d1521151e5` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #133, #135, #136, #137. A latência da fonte era a mesma para todas as UFs. A sonda mede o host do catálogo sem enviar dados, e a recusa de TLS sem certificado conta como resposta. ServiceStatus ganhou latencyKind (server|source); a janela fica em latency-window.json pelo cache do Actions e recomeça a cada mudança de method (tls-handshake-v3). Timeout de 5 s por host e 10 s por rodada (#135), sonda depois da coleta porque junto o trabalho inflava os números (#136), e só o handshake TLS porque os runners do GitHub perdem os primeiros pacotes e o TCP só completa nas retentativas de 1, 3 e 7 s (#137). Refina o ADR-23, que passa a valer só para a reserva.

## Alternatives Considered

Copiar a latência da página da fonte: igual para todas as UFs. Medir TCP+TLS: inflado pelas retentativas do runner. Medir junto da coleta: relógio atrasado pelo trabalho. DNS fica fora da medida.
