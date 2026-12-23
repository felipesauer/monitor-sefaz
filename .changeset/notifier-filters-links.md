---
'@monitor-sefaz/notifier': minor
---

`NOTIFY_UFS` e `NOTIFY_DOCUMENTS` filtram os avisos de um serviço (queda, volta e contingência) por estado e documento; um valor que não existe gera um aviso de configuração. O aviso de Nota Técnica e o de publicação oficial levam o link do documento em todos os canais de texto, e no ntfy tocar nele abre a página. No Slack, `&`, `<` e `>` do texto passam a ser escapados.
