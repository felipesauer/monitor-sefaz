---
status: accepted
date: 2026-12-21
mnema-decision: 01a2990a-1646-7000-9fb2-35ced9e21123
---

# A página do BP-e (/bpe/) fica ligada só pelo rodapé, como a da NFS-e Nacional, sem aba própria no cabeçalho

> Derived from the signed record: this file is a reading of decision 01a2990a-1646-7000-9fb2-35ced9e21123 (ADR-29), not the source of truth. Change the decision in the record, never here; `mnema show 01a2990a-1646-7000-9fb2-35ced9e21123` and `mnema verify` say what the record holds.

## Decision Outcome

Nenhum outro documento tem aba própria no cabeçalho, que guarda só as abas gerais (Início, Contingência, Ocorrências, Disponibilidade, Notícias, Integrações) e já teve problema de espaço a 1280 px (#224). A NFS-e Nacional já segue esse padrão. A PR #266 propôs a aba e o próprio contribuidor ofereceu deixar só no rodapé.

## Alternatives Considered

Aba BP-e no cabeçalho (proposta da #266): mais visibilidade para um documento só, abriria precedente para uma aba por documento e aperta o cabeçalho.
