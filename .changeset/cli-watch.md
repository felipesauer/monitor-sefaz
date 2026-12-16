---
'@monitor-sefaz/cli': minor
---

Comando `watch`: lê o status de novo a cada minuto (`--interval`) e sai com 2 quando algum serviço vigiado sai do normal; com `--until-ok`, espera tudo voltar e sai com 0. `--max-wait` dá um prazo. A opção `--doc` (também no `status`) limita a um documento, como `--doc nfe`.
