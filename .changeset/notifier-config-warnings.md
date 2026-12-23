---
'@monitor-sefaz/notifier': minor
---

Configuração errada e falha de entrega deixam de passar caladas. `NOTIFY_EVENTS` aceita os tipos em qualquer caixa, e `warnings` (em `Notifier` e no retorno de `parseNotifierConfig`) lista os tipos desconhecidos e as variáveis pela metade, como o token do Telegram sem o chat. O `notify` devolve também `failures`, com o canal, o motivo e o código HTTP, e `describeFailures` os põe em linhas para o log. Os erros dos canais agora são `DeliveryError`, sem a URL do webhook nem o token, que o erro cru do `fetch` trazia.
