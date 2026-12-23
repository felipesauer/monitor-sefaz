---
'@monitor-sefaz/core': minor
---

O `AvailabilityCollector` lê a "Última Verificação" da página da Receita, a publica em `sourceCheckedAt` e descarta a página com mais de 30 minutos (`AVAILABILITY_MAX_AGE_MS`): parada no ar, ela seguia dizendo que estava tudo operacional. O parser do SVRS também deixa de aceitar um ícone verde ao lado de um cStat 108 ou 109, e conta o serviço caído que vier com outro nome na linha.
