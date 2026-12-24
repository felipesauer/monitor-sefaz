---
'@monitor-sefaz/cli': patch
---

`status MT --doc cte --doc nfe` agora dá erro (código 1) e diz o que fazer. Antes, o CLI ficava só com o último documento e podia sair com 0 com o primeiro fora do ar. Vale para toda opção com valor.
