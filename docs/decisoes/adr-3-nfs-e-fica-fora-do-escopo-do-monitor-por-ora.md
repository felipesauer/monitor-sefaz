---
status: superseded by ADR-34
date: 2026-10-26
mnema-decision: 01a17a19-dd08-7000-99cb-966f29941b9b
superseded-by: ADR-34
---

# NFS-e fica fora do escopo do monitor por ora

> Derived from the signed record: this file is a reading of decision 01a17a19-dd08-7000-99cb-966f29941b9b (ADR-3), not the source of truth. Change the decision in the record, never here; `mnema show 01a17a19-dd08-7000-99cb-966f29941b9b` and `mnema verify` say what the record holds.

## Decision Outcome

Escolha de quem mantém o projeto, em 2026-10-26. A NFS-e não segue o modelo de webservice de status de SEFAZ: pelo Decreto 12.955/2026 a autorização de uso é a recepção da DPS pelo sistema emissor com a geração da NFS-e (art. 131, I), que pode ser da RFB, do CGNFS-e ou do CGIBS (art. 130), ou do município. Não encontrei WS de status nem página pública de disponibilidade: o portal gov.br/nfse não traz indicador de status e os Swagger do SEFIN Nacional e do ADN não abriram do meu ambiente (403 e erro de TLS). Medir seria uma sonda de alcance (HTTP/TLS), outra grandeza que o cStat, e cobrir municípios seria um projeto próprio. Reavaliar quando houver endpoint ou página pública de status. NFS-e Via e DeRE seguem a NFS-e (recepção, sem WS de status confirmado). Foi escolhida pelo mantenedor em 26/10/2026 a partir do estudo de cobertura.

## Alternatives Considered

Sonda de alcance do Ambiente Nacional (uma linha 'NFS-e Nacional' medindo HTTP/TLS contra os hosts do ADN/Emissor): adiado, porque mede outra coisa que o cStat e antes seria preciso validar quais hosts respondem sem credencial. Cobrir municípios (capitais e provedores ABRASF): descartado por custo alto e manutenção contínua, um projeto dentro do projeto.
