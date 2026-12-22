---
status: accepted
date: 2026-11-10
mnema-decision: 01a1c6e5-3133-7000-a6be-c2e77a9438b7
---

# Corrigir URLs de NF-e/NFC-e e o SVSP do CT-e só com a lista oficial e o endpoint-check raso; validação SOAP fica para quando houver certificado

> Derived from the signed record: this file is a reading of decision 01a1c6e5-3133-7000-a6be-c2e77a9438b7 (ADR-8), not the source of truth. Change the decision in the record, never here; `mnema show 01a1c6e5-3133-7000-a6be-c2e77a9438b7` and `mnema verify` say what the record holds.

## Decision Outcome

Em 2026-11-10 o mantenedor está sem certificado A1 válido: o configurado venceu em 17/09/2026 e era e-CPF. As correções seguem neste ciclo, como ele decidiu, com a evidência disponível sem certificado: a "Relação de Serviços Web" do Portal da NF-e, do CT-e e do SVRS, mais o endpoint-check, que separa caminho inexistente (404/410/DNS) de caminho que pede certificado de cliente. A consulta SOAP com cStat (M7) entra quando houver certificado válido, de preferência e-CNPJ, porque a SEFAZ-SP recusa e-CPF com cStat 282.

## Alternatives Considered

Adiar as correções até haver certificado: recusado, porque o mantenedor quer as correções neste ciclo e a lista oficial já é fonte primária. Usar um certificado de teste público (nfephp): inútil, são autoassinados e a SEFAZ os recusa no handshake.
