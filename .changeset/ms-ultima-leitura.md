---
'@monitor-sefaz/core': minor
---

A fonte da SEFAZ-MS passa a valer pela última leitura boa quando a página não responde, com o horário dela e o limite de 15 minutos que já existia: a NF3e de MS, que não tem outra fonte, deixa de ficar sem estado por uma ou duas rodadas perdidas. O `SefazMsCollector` aceita um `SefazMsReadingStore` para guardar essa leitura (na memória, por padrão), o `ConsensusCollector.createForNode` o recebe no quinto argumento, e o motivo da falha fica em `lastError()`. O prazo da página cai de 15 para 10 segundos, e o de abrir a conexão, para 5.
