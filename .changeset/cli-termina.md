---
'@monitor-sefaz/cli': patch
'@monitor-sefaz/mcp': patch
---

O comando sempre termina depois do erro: no Node 22, com um proxy que derruba a conexão, o processo ficava preso. A mensagem de falha também deixa de mostrar um "(0)" quando o proxy recusa o site.
