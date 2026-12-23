---
'@monitor-sefaz/notifier': minor
---

Uma queda grande não perde mais avisos no limite de taxa do canal. As mudanças da mesma rodada saem juntas, por tipo, documento e autorizador ("SVRS: NF-e fora do ar em AC, AL"), divididas quando passam do tamanho que o canal aceita. Cada canal tem uma fila que respeita o `Retry-After` de um HTTP 429, com teto de 30 s por `notify` (`maxTotalMs` muda). O webhook genérico segue com um evento por envio, agora com o autorizador em `payload.authorizer` e no máximo quatro envios ao mesmo tempo. `sent` e `failed` continuam contando eventos. Quem tem um canal próprio pode juntar eventos com o método opcional `messages`; sem ele, recebe um `send` por evento, até quatro ao mesmo tempo. O texto maior que o limite do canal passa a ser cortado com reticências.
