---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': minor
---

Nova fonte de status oficial: a página de disponibilidade da SEFAZ-MS (`sefazms`). Ela traz o estado da consulta de status de NF-e, NFC-e, CT-e, BP-e, NFCom e NF3e de MS, e entra no consenso depois da SEFA-PR e antes do IntegraNotas. A NF3e de MS passa a ter leitura. O `cStat` dessa fonte é derivado do estado, como na Receita. Quem lê o campo `source` com o contrato antigo continua funcionando, porque a leitura é tolerante.
