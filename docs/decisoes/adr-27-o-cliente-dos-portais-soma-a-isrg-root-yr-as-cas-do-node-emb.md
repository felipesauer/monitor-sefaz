---
status: accepted
date: 2026-12-07
mnema-decision: 01a25102-e413-7000-9260-778519349033
---

# O cliente dos portais soma a ISRG Root YR às CAs do Node, embutida no core, em vez de desligar a verificação TLS ou depender da CA do sistema

> Derived from the signed record: this file is a reading of decision 01a25102-e413-7000-9260-778519349033 (ADR-27), not the source of truth. Change the decision in the record, never here; `mnema show 01a25102-e413-7000-9260-778519349033` and `mnema verify` say what the record holds.

## Decision Outcome

Desde ~02/12/2026 o portal da NF-e (www.nfe e hom.nfe.fazenda.gov.br) usa um certificado Let's Encrypt emitido pela intermediária YR2 sob a ISRG Root YR (raiz de 2025), que o conjunto de CAs embutido no Node ainda não traz. Com isso a lista de Notas Técnicas falhava em toda coleta, e a página de disponibilidade da Receita perdia a NF-e e a NFC-e (de 135 para 81 serviços). Embutir a raiz oficial (PEM de letsencrypt.org, SHA-256 conferido em teste) e somá-la às CAs do Node mantém a verificação ligada, vale para o Actions, a API e quem usa o pacote, e some sozinha quando o Node passar a trazê-la (sem duplicar). Na mesma PR as Notas Técnicas passam a ser decodificadas pelo charset do header (UTF-8), e o collector conserta os títulos salvos com mojibake antes de comparar, para as 327 notas antigas não voltarem como novas e notificarem.

## Alternatives Considered

rejectUnauthorized: false no portal: abre a porta para interceptação justamente na fonte oficial. NODE_EXTRA_CA_CERTS só no workflow: corrige o Actions e deixa a API, o self-host e quem consome o pacote quebrados. --use-system-ca: depende da raiz já estar no repositório de CAs do runner, o que não é garantido para uma raiz tão nova. Mudar a chave das NTs para só o link: muda a identidade de dedup de notas sem link e não conserta os títulos já publicados.
