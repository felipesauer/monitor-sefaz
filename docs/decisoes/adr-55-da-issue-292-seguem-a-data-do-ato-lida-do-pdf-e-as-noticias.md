---
status: accepted
date: 2026-12-21
mnema-decision: 01a29a44-d3f5-7000-93c8-d707b4fcb55f
---

# Da issue #292, seguem a data do ato lida do PDF e as notícias da Fazenda e do CGIBS pela listagem do gov.br; STF, busca no DOU, categoria nova e temas ficam para depois, e a get_sefaz_situation não entra por ora

> Derived from the signed record: this file is a reading of decision 01a29a44-d3f5-7000-93c8-d707b4fcb55f (ADR-55), not the source of truth. Change the decision in the record, never here; `mnema show 01a29a44-d3f5-7000-93c8-d707b4fcb55f` and `mnema verify` say what the record holds.

## Decision Outcome

A parte 1 (#293, notícias da Receita pela listagem do mês) entrou. A data do ato tirada do PDF corrige um erro visível (o Ato Técnico Conjunto 13/2026 aparece com a data em que o monitor o viu) e cabe no actContent.ts, com regra determinística. Fazenda e CGIBS são fontes oficiais lidas pelo mesmo parser da listagem do gov.br. STF e a busca no Diário Oficial são ruidosas, têm termos de uso a conferir e sofrem os mesmos timeouts do gov.br no runner (#288). A categoria decision e o agrupamento por tema mudam o formato do news.json com uma regra heurística. A get_sefaz_situation diria a um assistente de IA o que vale legalmente numa data, com uma ordem de força entre as fontes: é interpretação tributária, e o MCP do monitor só repassa dados e diz ao assistente que não conclua.

## Alternatives Considered

Aceitar tudo como proposto: põe interpretação tributária no MCP e fontes ruidosas no feed antes de resolver os timeouts. Segurar tudo até a #288: atrasa a correção da data dos atos, que não depende da rede do runner para ser escrita e testada.
