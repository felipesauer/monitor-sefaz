---
status: accepted
date: 2026-12-22
mnema-decision: 01a29b7b-29cc-7000-a2ad-fc5a019da8f7
---

# O monitor-sefaz mostra o mnema de forma indireta, pelo que serve a quem contribui: decisões legíveis em docs/, seção no CONTRIBUTING, revisões citando a decisão com link e um job de mnema verify no CI; nada no site público do status

> Derived from the signed record: this file is a reading of decision 01a29b7b-29cc-7000-a2ad-fc5a019da8f7 (ADR-57), not the source of truth. Change the decision in the record, never here; `mnema show 01a29b7b-29cc-7000-a2ad-fc5a019da8f7` and `mnema verify` say what the record holds.

## Decision Outcome

Quem chega para contribuir quase sempre trabalha com um agente de IA, e o .mnema/ hoje só é lido pelo agente (AGENTS.md); no GitHub ele é ilegível. Mostrar as decisões com motivo e alternativas ajuda quem vai propor algo a ver o que já foi decidido, e o mnema aparece como a ferramenta que gerou aquilo, com crédito explícito. Medido em 21/12/2026: 72 visitantes únicos em 14 dias (cerca de 5 por dia; os 10 mil clones são da coleta), 3 contribuidores externos; o alcance é modesto e o público certo é o de contribuidores, não o de quem consulta o status. Fatos técnicos: o pacote @mnema/code 0.1.10 exige Node ^24.15 ou >=26 (o CI do projeto roda em Node 22), então o verify vai num job próprio; o mnema verify roda em 0,2 s; o mnema site falha nessa versão (site verifier não buildado); o export --madr gera 56 arquivos, sem as observações posteriores às decisões e com o esqueleto em inglês.

## Alternatives Considered

Promover no site público do status (banner, rodapé): o visitante dali quer saber da SEFAZ, e propaganda fora do assunto desgasta o projeto. Não fazer nada: o registro segue invisível para quem contribui. Pôr o mnema verify no job verify do ci.yml: o portão roda em Node 22, que o pacote não suporta, e uma falha da ferramenta bloquearia PRs de código.
