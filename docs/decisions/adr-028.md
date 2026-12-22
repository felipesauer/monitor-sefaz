---
status: accepted
date: 2026-12-07
mnema-decision: 01a25110-b91a-7000-9a2d-635fccaae46e
---

# As Notas Técnicas passam a ser coletadas por documento, das listas oficiais de cada um, e a primeira leitura de um documento só semeia, sem notificar

> Derived from the signed record: this file is a reading of decision 01a25110-b91a-7000-9a2d-635fccaae46e (ADR-28), not the source of truth. Change the decision in the record, never here; `mnema show 01a25110-b91a-7000-9a2d-635fccaae46e` and `mnema verify` say what the record holds.

## Decision Outcome

O painel só tinha a lista da NF-e, sem documento, e mostrava as 5 primeiras do arquivo, que eram as mais antigas: uma NT nova nunca aparecia. Fontes: NF-e/NFC-e, NF3e e NFCom nas listas por seção do portal da NF-e; CT-e e BP-e na lista do portal do CT-e, separadas pelo título (as do MDF-e que aparecem lá são descartadas, porque também estão no SVRS); MDF-e e DC-e na página Documentos do SVRS. A NFC-e não tem lista própria. Na primeira vez que um documento aparece, a lista inteira entra no arquivo sem virar notificação (eram ~150 NTs de uma vez). Ordenação pela data de publicação; na falta dela, pelo ano do número da NT; por último, pelo dia em que o monitor a viu. A regra fica no contracts, compartilhada por collector e web. document e publishedAt entram opcionais no schema; ausente, o documento é NF-e, que era a única lista antes.

## Alternatives Considered

Classificar as NTs da lista da NF-e pelo título: o portal já separa as listas por documento, e o título do NF3e/NFCom nem sempre diz o documento. Usar o SVRS para todos os documentos: para NF-e e CT-e a fonte oficial é o portal da Receita. Notificar o lote inicial: uma rajada de ~150 alertas antigos nos canais. Ordenar pelo firstSeenAt: as NTs antigas vistas hoje pela primeira vez iriam para o topo.
