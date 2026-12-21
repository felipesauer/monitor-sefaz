---
'@monitor-sefaz/mcp': minor
---

MCP: ferramenta nova `get_sefaz_situation`, com o que vale para um documento numa data. Ela separa as Notas Técnicas já em produção, as só em homologação, as previstas e as sem data, e mostra a emissão obrigatória em vigor e a que ainda vem. Lista também as publicações recentes que podem mudar isso, agrupadas pela NT citada e da fonte mais forte para a mais fraca: ato publicado, Nota Técnica ou aviso do portal, Informe Técnico e anúncio. Quando um anúncio de adiamento é mais novo que o último ato, ela avisa. Uma data só com o mês ("03/2027") só conta como chegada depois que o mês acaba.
