---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c8b7-3ca2-7000-9f98-86313a7e7546
---

# O history.json estático guarda 7 dias com um ponto por hora por serviço, em vez do teto de bytes que cortava a ~10 h

> Derived from the signed record: this file is a reading of decision 01a1c8b7-3ca2-7000-9f98-86313a7e7546 (ADR-22), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c8b7-3ca2-7000-9f98-86313a7e7546` and `mnema verify` say what the record holds.

## Decision Outcome

Com a coleta a cada 5 min, o teto de 2 MB do history.json (ADR-9) guardava só ~10 h dos 7 dias de retenção. Isso só pesa quando o Worker cai e o site volta para o estático, mas é exatamente quando o histórico mais importa. Reduzir a um ponto por hora (o pior estado da hora, como no histórico compacto do KV) cabe 7 dias em ~1,8 MB. O teto de bytes continua como trava de segurança. O mantenedor escolheu "Um ponto por hora, 7 dias (Recomendado)".

## Alternatives Considered

Publicar o histórico compacto em run-length, no formato do KV: guarda 72 h ou mais em ~300 KB, mas o site passaria a ler outro formato, numa PR maior. Subir o teto para ~6 MB: ~30 h de fallback e mais JSON para o navegador processar. Manter: fallback de ~10 h.
