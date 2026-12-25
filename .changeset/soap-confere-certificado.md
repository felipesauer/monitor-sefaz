---
'@monitor-sefaz/core': minor
---

O `AxiosSoapClient` agora confere se o certificado do servidor é mesmo da SEFAZ. Antes ele aceitava qualquer um, e alguém no meio da rede podia forjar o status. A cadeia SSL da ICP-Brasil vem no pacote, somada às raízes do Node e às de `NODE_EXTRA_CA_CERTS`. Um servidor que não confere dá `ServiceState.Error`, com o motivo em `error`; para voltar ao comportamento antigo, passe `rejectUnauthorized: false`. As consultas aos portais também passam a usar as raízes de `NODE_EXTRA_CA_CERTS`. O pacote exporta `sefazCertificates()`, a lista que ele usa.
