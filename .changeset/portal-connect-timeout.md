---
'@monitor-sefaz/core': minor
---

As fontes dos portais (Receita e SVRS) desistem em 5 s de um servidor que não abre a conexão, em vez de esperar os 20 s da página em cada tentativa. Uma página que conectou e está lenta continua com o prazo inteiro.
