---
'@monitor-sefaz/core': minor
'@monitor-sefaz/contracts': minor
---

Nova fonte de status: a API pública do Monitor Nacional DF-e, da SEFA-PR (`SefaPrCollector`). Ela traz o `cStat` real da consulta de status dos autorizadores próprios que nenhuma página pública cobre: o BP-e de MG, MS, MT, PR e SP e a NF3e de MG e PR. Só devolve o serviço quando o autorizador do catálogo é o mesmo que a SEFA-PR publica, recusa a resposta de outro documento ou ambiente, e descarta leitura com mais de 15 minutos. Faz uma requisição por documento, sem novas tentativas. O `StatusCollectorLike` ganha o `expectedServices()` opcional, para a cobertura de uma fonte que cobre só parte do documento não virar drift falso; no `SefaPrCollector`, ele conta só os autorizadores que a SEFA-PR publicou na última rodada. No contrato, o enum `statusSource` ganha `sefapr`. O `ConsensusCollector.createForNode()` já a inclui, atrás de um disjuntor (`withSefaPrBreaker`) que para de chamar a API até o prazo de um 429 ou por 30 minutos depois de 4 falhas seguidas; quem roda um processo por coleta passa um `SefaPrBreakerStore` para guardar o estado.
