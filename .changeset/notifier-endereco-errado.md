---
'@monitor-sefaz/notifier': patch
---

O endereço errado de um canal (sem o `https://`, entre aspas, só com espaços, ou o do ntfy sem o tópico) e o `NOTIFY_TELEGRAM_CHAT_ID` só com espaços aparecem em `warnings` ao iniciar, sem mostrar o valor. Antes, o erro só era descoberto no primeiro aviso perdido.
