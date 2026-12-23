---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': minor
'@monitor-sefaz/notifier': patch
---

O resumo separa os serviços sem leitura. `failing` agora conta só o que está fora do ar ou instável, `unread` diz quantos ficaram sem leitura porque a fonte do monitor não respondeu, e `availability` é a porcentagem entre os serviços lidos. Antes, uma fonte fora do ar aparecia como queda da SEFAZ. O `contracts` exporta `summarizeServices` e `isFailing`, o `StatusReport` do `core` faz a mesma conta e o resumo diário do `notifier` mostra os serviços sem leitura.
