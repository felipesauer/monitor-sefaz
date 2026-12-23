---
'@monitor-sefaz/mcp': minor
---

As ferramentas não afirmam mais o que o monitor não leu:

- Com a coleta parada, todas avisam a idade dos dados (`stale: true` no `structuredContent`): depois de 20 minutos no status, nas ocorrências e na disponibilidade, e de 3 horas nas publicações. A `list_sefaz_incidents` deixa de dizer "nenhuma queda" do período sem leitura, e a queda em andamento conta só até a última leitura.
- No `get_sefaz_status`, serviço sem dados sai com `up: null`, e não `false`. Ele fica fora de `total` e do "2 de 3 no ar", e é contado em `noData`.
- `list_sefaz_news` com `days: null` vale como sem o parâmetro (antes filtrava 30 dias calado).
- Cada leitura do site desiste depois de 10 segundos, e a falha de rede diz o código (`ENOTFOUND`, `ECONNREFUSED`).
- Um lote aceita até 20 mensagens (`MAX_BATCH`), e o corpo HTTP para de ser lido quando passa de 64 KB.
