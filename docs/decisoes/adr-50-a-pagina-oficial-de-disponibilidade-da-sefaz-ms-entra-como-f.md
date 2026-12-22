---
status: accepted
date: 2026-12-21
mnema-decision: 01a29934-efea-7000-bedd-d4e1a0862a83
---

# A página oficial de disponibilidade da SEFAZ-MS entra como fonte de status (BP-e, NF3e e os outros documentos de MS), implementada pelo mantenedor, fechando a última etapa do épico #264

> Derived from the signed record: this file is a reading of decision 01a29934-efea-7000-bedd-d4e1a0862a83 (ADR-50), not the source of truth. Change the decision in the record, never here; `mnema show 01a29934-efea-7000-bedd-d4e1a0862a83` and `mnema verify` say what the record holds.

## Decision Outcome

A página disponibilidade.sefaz.ms.gov.br é oficial, sem login, e se atualiza a cada minuto. Ela publica, no payload RSC do Next.js, o ultimoStatus (Verde, Amarelo ou Vermelho) e o horarioConsulta do StatusServico de NF-e, NFC-e, NF3-e, CT-e, BP-e e NFCom de MS. É a única leitura pública da NF3e de MS (a SEFA-PR publica a NF3e no SVRS, e o catálogo a põe em autorizador próprio) e confirma o BP-e de MS por fonte estadual oficial. O mantenedor escolheu fazer agora, em vez de esperar o contribuidor que listou a etapa.

## Alternatives Considered

Oferecer a etapa ao contribuidor (frafaelptu), que a listou no épico: o mantenedor preferiu fazer agora. Deixar para depois: a NF3e de MS continuaria sem leitura. Webservice SOAP direto com certificado A1: o certificado está vencido, e a ADR-3 do certificado não deixa usá-lo no CI.
