---
status: accepted
date: 2026-12-21
mnema-decision: 01a298fa-42c0-7000-8cce-712666d4a143
---

# O mantenedor corrige os achados da revisão das PRs #266/#267 do épico #264 em vez de devolvê-las ao contribuidor, para liberar o BP-e logo

> Derived from the signed record: this file is a reading of decision 01a298fa-42c0-7000-8cce-712666d4a143 (ADR-47), not the source of truth. Change the decision in the record, never here; `mnema show 01a298fa-42c0-7000-8cce-712666d4a143` and `mnema verify` say what the record holds.

## Decision Outcome

A revisão de 21/12/2026 validou a #265 e achou nas #266/#267: fila de PDFs que trava e baixa de qualquer host, atos marcados como BP-e por engano, RSS que quebra com caractere de controle, texto de portal cru no MCP e o teto de 150 itens do news.json expulsando 36 NTs antigas de outros documentos. São correções localizadas sobre um trabalho que funciona com dados reais; corrigir aqui encurta o ciclo.

## Alternatives Considered

Mergear as três e abrir issues para depois: publicaria RSS quebrável e atos errados na página do BP-e. Devolver ao contribuidor e esperar: atrasa a entrega. Segurar tudo: a #265 já está validada.
