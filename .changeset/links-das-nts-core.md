---
'@monitor-sefaz/core': patch
---

O parser das listas de Notas Técnicas devolve o "+" que os portais da NF-e e do CT-e escrevem como espaço no código do arquivo (`conteudo=...`). Antes o espaço saía e o link ficava com um caractere a menos, sem abrir a NT.
