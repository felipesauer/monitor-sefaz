---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/mcp': patch
---

Ajustes da revisão da área do BP-e. No contrato, `NEWS_MAX_ITEMS` passa de 150 para 200, para as
publicações do BP-e não tirarem do feed as Notas Técnicas mais antigas dos outros documentos;
`newsItemSchema` ganha o `noteAttempts` opcional (quantas vezes a leitura do PDF falhou); e o
`isTaxReform` só reconhece as siglas IBS, CBS, RTC e CGIBS em maiúsculas. No MCP, todo texto vindo
do `news.json` (título, fonte, resumo, cronograma, conteúdo da NT e datas) sai sem caracteres de
controle e com tamanho limitado, e o conteúdo fora do formato é descartado item a item em vez de
derrubar a ferramenta.
