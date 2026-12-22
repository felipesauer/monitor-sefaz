---
status: accepted
date: 2026-12-22
mnema-decision: 01a29b75-562f-7000-a4fb-42e252e5083c
---

# ADR: Certificado A1 da API validado no boot com createSecureContext; a causa da recusa (senha, formato PKCS#12 antigo, arquivo não PFX) vai no aviso, e só STATUS_SOURCE=soap para sem certificado válido (PR #309, ajustada pelo mantenedor)

> Derived from the signed record: this file is a reading of decision 01a29b75-562f-7000-a4fb-42e252e5083c (ADR-56), not the source of truth. Change the decision in the record, never here; `mnema show 01a29b75-562f-7000-a4fb-42e252e5083c` and `mnema verify` say what the record holds.

## Decision Outcome

A PR #309, do contribuidor novo pedro-joaquim244 (fecha a #301), passou na revisão de segurança (3 arquivos em apps/api, sem rede, dependência, workflow ou script) e nos testes. createSecureContext é a mesma validação que o https.Agent do SoapClient faz no mTLS, então o que passa no boot é o que funciona depois. Testado com PFX reais descartáveis: um PFX legado (RC2-40) com a senha certa caía em "senha incorreta", e o OpenSSL já distingue os casos (mac verify failure x ERR_CRYPTO_UNSUPPORTED_OPERATION), então o aviso diz a causa e, no legado, o caminho (reexportar ou NODE_OPTIONS=--openssl-legacy-provider). O mantenedor fez os ajustes na branch do contribuidor (maintainerCanModify) e tirou a reformatação sem relação do server.ts, para mergear sem nova rodada. Os testes simulam o OpenSSL com vi.mock('node:tls') porque o repositório não guarda arquivo de certificado, nem de teste.

## Alternatives Considered

Comentar e esperar o contribuidor ajustar: mais uma rodada por dois ajustes pequenos e já testados. Mergear como veio e abrir issue para a mensagem: deixaria a reformatação do server.ts na história e a mensagem enganosa para quem tem A1 antigo. Commitar um PFX de teste para cobrir o caminho aceito: o AGENTS.md proíbe certificados no repositório.
