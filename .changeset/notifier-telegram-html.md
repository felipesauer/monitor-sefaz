---
'@monitor-sefaz/notifier': patch
---

O Telegram deixa de recusar (HTTP 400) o aviso com `_`, `*` ou `[` no texto, como a Nota Técnica "NT2023.002_v1.02". A mensagem agora vai em HTML, com `&`, `<` e `>` escapados: `toTelegramPayload` devolve `parse_mode: 'HTML'`.
