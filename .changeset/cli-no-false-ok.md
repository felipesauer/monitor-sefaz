---
'@monitor-sefaz/cli': minor
---

O CLI não diz mais "tudo normal" sem ter lido:

- `status` sai com `2`, e não com `0`, quando nada do que foi pedido teve leitura, quando falta NF-e, NFC-e, CT-e, MDF-e ou DC-e numa UF, ou quando a leitura tem mais de 20 minutos. O que ficou sem leitura aparece no quadro e em `unread` no `--json`.
- `watch --until-ok` só termina com uma leitura recente e com todos os serviços que já viu. Sem `--until-ok`, o serviço que some da leitura conta como sem dados, e o comando sai com `2`.
- `--max-wait` espera até o fim do prazo e lê uma última vez. Sem nenhuma leitura no período, sai com `1`; com a coleta parada, com `2`.
- O quadro mostra a data da leitura, e não só a hora ("atualizado em 15/12/2026 às 13:00"), e avisa quando ela é velha.
- Cada leitura desiste depois de 15 segundos sem resposta, e a falha de rede diz o código (`ENOTFOUND`, `ECONNREFUSED`).
- `monitor-sefaz status | head -1` não termina mais com erro `EPIPE`.

Na biblioteca: `FormatOptions` aceita `doc` e `now`, `fetchStatus` aceita o prazo no terceiro argumento, e são novos `isStale`, `staleNote`, `unreadIn` e `lacksReading`.
