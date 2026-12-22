---
status: accepted
date: 2026-12-21
mnema-decision: 01a298f0-fc28-7000-a0d6-b296336b0393
---

# Os PDFs do Portal da NF-e abrem no leitor a partir de uma cópia feita pela coleta em Node (data/pdf/, as 40 mais recentes), e os dos outros portais pela rota /pdf do Worker, restrita a NF-e, CT-e e DF-e/SVRS

> Derived from the signed record: this file is a reading of decision 01a298f0-fc28-7000-a0d6-b296336b0393 (ADR-40), not the source of truth. Change the decision in the record, never here; `mnema show 01a298f0-fc28-7000-a0d6-b296336b0393` and `mnema verify` say what the record holds.

## Decision Outcome

PRs #217, #219, #220. A rota GET /pdf?url= do Worker confere %PDF, limita o tamanho e responde inline, mas o fetch da Cloudflare não reconhece a raiz ISRG Root YR do Portal da NF-e e não permite acrescentar uma CA. A coleta em Node já confia nela (ADR-27), então baixa até 10 PDFs por rodada (para depois de 3 falhas seguidas, só grava HTTP 200 com %PDF até 20 MB, nome = hash do link) e marca a publicação com pdfCopy; o leitor tenta a cópia e depois o Worker; "Baixar PDF" vai direto ao portal.

## Alternatives Considered

Buscar por http no Worker (#219): o portal só responde https. Desligar a verificação TLS no Worker: o Worker não permite. Copiar todos os PDFs: só os 40 mais recentes do Portal da NF-e, o resto segue pelo Worker.
