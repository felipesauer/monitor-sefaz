---
'@monitor-sefaz/notifier': minor
---

O `Notifier` ganha o `deliveriesFor(events)`, que diz o que vai sair e para quais canais, e o `notify` aceita uma função chamada a cada mensagem entregue. Com os dois, quem usa o pacote guarda os avisos antes do envio e não os perde se o processo reiniciar no meio.
