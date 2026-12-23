---
'@monitor-sefaz/core': patch
---

Mudança de formato num portal não estraga mais o status em silêncio. Com uma cor de ícone desconhecida na página do SVRS, o `SvrsParser` lê o texto ao lado dela; sem um texto conhecido, o autorizador fica em `Error`, e não mais instável. No `ConsensusCollector`, uma leitura em `Error` não vence a leitura conhecida de outra fonte e não conta em `collected`, então a fonte aparece como `degraded`; uma fonte sem nada coletado é sempre `degraded`, mesmo quando espera um serviço só. O `SefaPrCollector` espera uma lista fixa de serviços: um campo renomeado na API não dá mais 0 de 0.
