---
'@monitor-sefaz/mcp': patch
---

A lista de ocorrências diz "sem leitura desde 09:20" quando o monitor deixou de ler o serviço no meio da queda. Antes ela dizia que ele tinha voltado, ou que a queda seguia em andamento. O `structuredContent` traz a hora em `lastReadAt`.
