---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': patch
---

Os schemas passam a ler uma fonte de status que ainda não conhecem sem recusar o registro: no serviço, no ponto de histórico e no evento, o `source` desconhecido vira `undefined`; no resumo, a saúde dessa fonte sai da lista. Valor que não é texto continua recusado, e o JSON Schema de saída continua listando só as fontes do contrato. Novos `STATUS_SOURCES` e `isKnownStatusSource()`, também na entrada `/lite` (sem o Zod), para quem precisa filtrar ou listar as fontes. Quem lê um arquivo para completá-lo e gravá-lo de volta (como o histórico da coleta) deve validar pelo schema e gravar o JSON lido, senão apaga a fonte que ainda não conhece. No core, o `stateToCStat` das três fontes virou uma função só. A única diferença é a contingência na fonte da Receita, que passa a dar 107 em vez de `null`; essa fonte não produz esse estado hoje.
