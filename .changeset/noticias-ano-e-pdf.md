---
'@monitor-sefaz/contracts': minor
---

O feed de publicações não põe mais um ato antigo no topo só porque a coleta o viu hoje: sem data de publicação, `newsSortKey` usa o ano do ato ("Ajuste SINIEF 01/20" fica em 2020). Novos `actYear` e `newsYear` dão esse ano, e `isPortalFileLink` com `PORTAL_FILE_HOSTS` dizem se um link é um arquivo dos portais oficiais (o que o Worker repassa em `GET /pdf` para abrir no navegador).
