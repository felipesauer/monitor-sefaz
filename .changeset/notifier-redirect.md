---
'@monitor-sefaz/notifier': minor
---

Um canal que redireciona (HTTP 301, 302, 303, 307 ou 308) conta como falha, com uma mensagem que manda configurar o endereço final. Antes o `fetch` seguia o redirecionamento com um GET sem corpo, e o aviso perdido contava como enviado. O Google Apps Script, que redireciona depois de processar, segue contando como entregue. Um `FetchLike` próprio passa a receber `redirect: 'manual'` nas opções.

O aviso de um serviço só sai em português ("NF-e fora do ar em SP"), como os agrupados, e o de quem sai da contingência já fora do ar ou lento deixa de ser verde. `NOTIFY_DIGEST_HOUR` inválida, ou com um `NOTIFY_EVENTS` sem `DAILY_DIGEST`, gera um aviso de configuração.
