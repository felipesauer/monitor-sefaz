---
'@monitor-sefaz/core': patch
---

O cliente dos portais (`createPortalClient`) passa a confiar também na ISRG Root YR, raiz nova da Let's Encrypt que o portal da NF-e (`www.nfe` e `hom.nfe.fazenda.gov.br`) usa desde dez/2026 e que ainda não está nas CAs do Node. Sem ela, a página de disponibilidade da NF-e/NFC-e e a lista de Notas Técnicas falhavam com "unable to get local issuer certificate". A verificação TLS continua ligada: a raiz é somada às CAs do Node.

As Notas Técnicas passam a ser decodificadas pelo charset do header HTTP (a página vem em UTF-8, apesar do `<meta>` em ISO-8859-1), e os títulos deixam de sair com mojibake ("TÃ©cnica").
