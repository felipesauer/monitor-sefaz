---
'@monitor-sefaz/contracts': patch
---

Corrige a validação de statusQuerySchema: normaliza UF e documento em qualquer caixa, inclusive os documentos com hífen, e rejeita filtros desconhecidos com orientação sobre os valores aceitos.
