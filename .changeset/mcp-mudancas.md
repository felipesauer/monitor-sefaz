---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/mcp': minor
---

MCP: ferramenta nova `list_sefaz_changes`, com o que vai mudar no BP-e, o prazo, os eventos, as
rejeições e em que cada Nota Técnica mexe. O `list_sefaz_news` ganha busca por palavra, período e
reforma tributária, e o `get_svrs_maintenance` mostra os avisos de parada. As respostas dizem o que
o monitor não lê, em vez de "nenhuma queda", e um parâmetro desconhecido volta como erro. No
contrato, `newsItemSchema` ganha `note` e `incidentArchiveSchema` ganha `readSince`.
