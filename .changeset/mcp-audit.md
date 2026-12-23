---
'@monitor-sefaz/mcp': minor
---

- `list_sefaz_changes` aceita "NT 2026.006", como o `get_sefaz_timeline`; antes dizia que a NT não tinha prazo lido.
- `list_sefaz_news` com `document: "NFCe"` traz também as Notas Técnicas da NF-e, que valem para as duas.
- `get_sefaz_timeline` com `note` e sem `document` procura em todos os documentos, e a resposta traz no máximo as 60 publicações mais recentes.
- `get_svrs_maintenance` devolve `stale: null` e `notices: null` quando não consegue ler os avisos.
- O servidor local confere `--url` ao iniciar, aceita `--help` e `--version`, e lê instância com usuário e senha no endereço sem mostrá-los no erro.
