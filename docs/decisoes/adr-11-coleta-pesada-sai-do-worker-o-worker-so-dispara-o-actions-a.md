---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c707-fe18-7000-af1f-5953ff5de040
---

# Coleta pesada sai do Worker: o Worker só dispara o Actions a cada 5 min, e o Actions grava o histórico no KV e publica no Pages sem commit

> Derived from the signed record: this file is a reading of decision 01a1c707-fe18-7000-af1f-5953ff5de040 (ADR-11), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c707-fe18-7000-af1f-5953ff5de040` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha do mantenedor em 2026-11-10 (opção A da D13), depois da medição M11. Em 72 h o Cron Trigger disparou 863 de 864 vezes, mas 55% das execuções foram cortadas por excesso de CPU (`exceededResources`), e as que completaram gastaram 164 ms de CPU na mediana contra o limite de 10 ms do Workers Free; otimizar não fecha essa diferença. O cron do Worker fica com um handler mínimo, que só faz o `workflow_dispatch` do collect.yml. O Actions, sem limite de CPU, coleta, grava o histórico compacto de 72 h no KV pela API do Cloudflare (288 escritas/dia, dentro das 1.000) e publica os JSONs no Pages sem commitar no repositório, cortando o history.json estático por retenção e tamanho (proposta: 7 dias ou 2 MB, o que vier primeiro). Assim o repositório para de crescer com os dados, o que cumpre o "corte para não ficar pesado" da ADR-9. Precisa de dois tokens criados pelo mantenedor: um do GitHub (só este repositório, Actions: write) como secret do Worker e um do Cloudflare com escrita no KV como secret do repositório.

## Alternatives Considered

B, dados commitados num branch órfão `data`, recriado por force-push quando passasse de N MB: recusado, porque mantém o peso no git e cria force-push periódico sem ganho sobre publicar direto. C, manter a coleta no Worker e otimizar para caber em 10 ms: recusado, porque a rodada custa 16× o limite e seguiria perdendo cerca de metade das execuções. Commitar no `main` como hoje, cortando só o arquivo: não encolhe o histórico do git (~350 MB/ano a 5 min), e o ruleset proíbe reescrever o `main`.
