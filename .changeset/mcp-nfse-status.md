---
'@monitor-sefaz/mcp': minor
---

Ferramenta nova, `get_nfse_status`: diz se a Sefin Nacional e o ADN da NFS-e Nacional estão no ar, com a disponibilidade e as quedas dos últimos 7 dias. Uma medição sem leitura aparece como "sem leitura", e não como queda. Pedir "NFS-e" nas outras ferramentas agora aponta para ela. Quem implementa a própria `DataSource` precisa do novo método `nfse()`.
