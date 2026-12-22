---
status: accepted
date: 2026-10-26
mnema-decision: 01a17a19-db53-7000-bd28-89201c958fec
---

# Fase 1 de cobertura: NF3e e NFCom, mais os pré-requisitos P1 e P2

> Derived from the signed record: this file is a reading of decision 01a17a19-db53-7000-bd28-89201c958fec (ADR-1), not the source of truth. Change the decision in the record, never here; `mnema show 01a17a19-db53-7000-bd28-89201c958fec` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha de quem mantém o projeto, em 2026-10-26, após o estudo de cobertura. NF3e (modelo 66) e NFCom (modelo 62) seguem o molde do BP-e (PR #32): o SVRS publica 4 serviços de cada em /Nf3e e /Nfcom/Disponibilidade e o SvrsParser atual os lê sem mudança; ambos já estão em vigor (03/08 e 01/10/2026, Ato Conjunto RFB/CGIBS nº 4). Entram junto com dois pré-requisitos: P1, calcular o `expected` por fonte no ConsensusCollector (hoje o denominador é o catálogo inteiro; com +54 linhas a fonte oficial 'availability' ficaria abaixo do piso e dispararia SOURCE_DEGRADED falso), e P2, corrigir o CT-e de AP, PE e RR, que o portal do CT-e atribui à SVSP e o catálogo manda para o SVRS. Cobertura pública é parcial por natureza: MG, MS, MT e PR (NF3e) e MG, MS, MT (NFCom) só aparecem no modo SOAP. Foi escolhida pelo mantenedor em 26/10/2026 a partir do estudo de cobertura.

## Alternatives Considered

NF3e, NFCom, CT-e OS e GTV-e: adiado, porque CT-e OS e GTV-e não têm WS de status próprio (usam CTeStatusServicoV4) e sem a dimensão 'serviço' virariam documentos sintéticos lendo outras colunas, de custo médio. Tudo com fonte pública (inclui NFAg): adiado, porque NFAg é ambiente único e geraria 27 linhas idênticas no modelo documento+UF. Só o terreno, sem documentos: descartado porque NF3e e NFCom já têm fonte pública legível e estão em vigor. NFGas e NF-e ABI: fora, pois as tabelas do SVRS estão vazias e a produção do NF-e ABI não consta da Relação de Serviços Web.
