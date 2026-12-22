---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6e5-333c-7000-9825-82c295da66bd
---

# Despachante no Worker dispara a coleta do Actions a cada 5 minutos, com teto de tamanho para os dados no repositório

> Derived from the signed record: this file is a reading of decision 01a1c6e5-333c-7000-9825-82c295da66bd (ADR-9), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6e5-333c-7000-9825-82c295da66bd` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha do mantenedor em 2026-11-10: "5 min, e com corte de dados no repo quando atingir um determinado tamanho para não ficar pesado". O cron do Actions entrega na prática uma coleta a cada ~5,2 h; um Cron Trigger mínimo no Worker (CPU desprezível, 1 subrequest) dispara o collect.yml por workflow_dispatch com um token fine-grained criado pelo mantenedor (só este repositório, só Actions: write, guardado como secret do Worker). Coleta (~35 s) mais deploy do Pages (~44 s) cabem na janela; o limite de 10 builds/h do Pages não vale para deploy por workflow próprio; repositório público não paga minutos. Com commit de dados a cada execução, o repositório cresceria ~1 MB/dia (~3,3 KB por coleta, 288/dia), e cortar os arquivos não encolhe o histórico do git; por isso a forma do corte (onde os dados vivem) é uma decisão à parte, ainda aberta.

## Alternatives Considered

Cadência de 30 min ou 1 h: recusada pelo mantenedor, que quer a janela de 5 min. Cron externo gratuito com o token: recusado, porque entrega o token a terceiro. Plano Paid do Cloudflare: fora, o mantenedor usa o Free.
