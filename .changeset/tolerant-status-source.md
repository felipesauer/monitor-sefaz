---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': patch
---

Os schemas passam a ler uma fonte de status que ainda não conhecem sem recusar o registro: no serviço, no ponto de histórico e no evento, o `source` desconhecido vira `undefined`; no resumo, a saúde dessa fonte sai da lista. Valor que não é texto continua recusado, e o JSON Schema de saída continua listando só as fontes do contrato. Novo `isKnownStatusSource()` para quem precisa filtrar. No core, o `stateToCStat` das três fontes virou uma função só, sem mudar o resultado.
