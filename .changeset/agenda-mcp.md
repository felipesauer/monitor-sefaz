---
'@monitor-sefaz/mcp': minor
---

`get_sefaz_timeline` e `list_sefaz_changes` trazem as datas de homologação e produção das Notas Técnicas de todos os documentos, e não só do BP-e. `list_sefaz_changes` aceita `document` para filtrar; sem ele, responde por todos. Quando um aviso posterior do portal mexe nas datas de uma NT, a resposta avisa e dá o link (`laterNotice` no conteúdo estruturado). Pedir NFC-e traz também as Notas Técnicas da NF-e, que valem para as duas.
