---
status: accepted
date: 2026-11-11
mnema-decision: 01a1c83f-ac21-7000-a73d-477e39486dbf
---

# O painel mostra uma fonte por autorizador na seção de operações, com o SVRS antes da Receita, e só lê o detalhe do estático

> Derived from the signed record: this file is a reading of decision 01a1c83f-ac21-7000-a73d-477e39486dbf (ADR-15), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c83f-ac21-7000-a73d-477e39486dbf` and `mnema verify` say what the record holds.

## Decision Outcome

A seção "Serviços do autorizador" (D2) lê o details.json e, quando o SVRS e o portal da Receita publicam o mesmo autorizador (NF-e do SVRS e do RS), mostra só um: o do SVRS, a mesma precedência oficial do ConsensusCollector. O SVRS traz o horário da aferição e o cStat, e duas listas quase iguais lado a lado confundem quem procura saber se a autorização está no ar. A contingência SVC que atende a UF entra à parte, e a homologação fica recolhida. O details.json só sai da coleta do Actions publicada no Pages, então o HybridDataSource delega o getDetails ao estático e a ApiDataSource devolve vazio. Se o arquivo faltar ou vier inválido, a seção some, como nas Notas Técnicas.

## Alternatives Considered

Mostrar as duas fontes lado a lado: repete as mesmas operações com rótulos diferentes e deixa o leitor decidir qual vale, que é o que o consenso já decide. Juntar as operações das duas fontes numa lista só: os rótulos não casam ("WS Autorizacao" × "Autorização4") e o estado de uma operação viraria uma mistura sem origem clara. Servir o detalhe pelo Worker: o Worker só despacha a coleta (ADR-11) e não guarda o details.json.
