---
'@monitor-sefaz/notifier': minor
---

Lentidão e falha de leitura deixam de sair como "🔴 Serviço fora do ar". O `SERVICE_DOWN` com `currentState: 'SLOWDOWN'` agora tem o título "🟡 Serviço instável" (e prioridade normal no ntfy), a passagem de lento para fora do ar gera um `SERVICE_DOWN` próprio, que antes se perdia, e a falha de leitura (`ERROR`) não gera mais queda, volta nem saída de contingência. Quem recebe os eventos crus pelo webhook deixa de receber `SERVICE_DOWN` com `currentState: 'ERROR'`. Exporta `labelForEvent`, que dá o título e a cor de um evento.
