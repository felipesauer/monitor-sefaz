---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/notifier': minor
---

Dois tipos novos de aviso para as paradas que o Portal DF-e do SVRS anuncia: `MAINTENANCE_ANNOUNCED`, para a parada nova, e `MAINTENANCE_CHANGED`, para a que mudou de dia ou de horário (`payload.change` `rescheduled`, com o horário antigo em `payload.previous`) ou saiu da agenda do portal (`cancelled`). Os canais mostram os documentos, o dia, o horário em Brasília e o link do aviso. O `NOTIFY_DOCUMENTS` vale para eles pela lista `payload.documents`, e o `pendingToRetry` guarda o aviso não entregue por até 3 dias, descartando o da parada que já passou.
