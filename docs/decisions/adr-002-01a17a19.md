---
status: accepted
date: 2026-10-26
mnema-decision: 01a17a19-dc31-7000-9d46-0a89976c6037
---

# Modelo do painel: camada de detalhe por autorizador×ambiente×serviço, sem trocar a chave documento:UF

> Derived from the signed record: this file is a reading of decision 01a17a19-dc31-7000-9d46-0a89976c6037 (ADR-2), not the source of truth. Change the decision in the record, never here; `mnema show 01a17a19-dc31-7000-9d46-0a89976c6037` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha de quem mantém o projeto, em 2026-10-26. O `documento:UF` continua sendo o cabeçalho (o estado de 'Status Serviço' que o painel mostra hoje) e o histórico compacto `history:v1` (KV e history.json) fica como está. O detalhe por autorizador × ambiente × serviço entra como um conjunto novo, mostrado no painel de detalhe. O dado já existe nas fontes públicas: o SVRS publica um estado por serviço com cStat e horário e o SvrsParser já o extrai (webServices), mas o coletor o reduz ao pior caso; a Receita publica 7 serviços por autorizador na NF-e e 6 no CT-e. Tamanho estimado: ≈184 linhas por ambiente (contra ≈750 se fosse UF×serviço). Homologação só para NF-e, NFC-e e CT-e, as únicas com fonte pública (hom.nfe e hom.cte). A chave `documento:UF` está montada em 5 pontos (mappers.ts, collect.ts, worker/index.ts, HybridCollector.ts, ConsensusCollector.ts) e em 2 formatos persistidos, então trocá-la custa muito mais do que a camada de detalhe. Foi escolhida pelo mantenedor em 26/10/2026 a partir do estudo de cobertura.

## Alternatives Considered

Trocar a chave para uma centrada no autorizador (history:v2): adiado por exigir migração ou descarte do histórico de 72 h, mudança em 5 pontos de código, contracts, Worker, API e web; resolveria as linhas duplicadas dos documentos de ambiente único, mas é a mudança grande e pode ser promovida depois, sobre a camada de detalhe. Manter só documento+UF: descartado porque os documentos nacionais (NFAg, NFGas, NF-e ABI) repetiriam 27 vezes o mesmo estado e porque a dimensão 'serviço' (Autorização, Consulta, Eventos) é o valor que o painel não entrega hoje.
