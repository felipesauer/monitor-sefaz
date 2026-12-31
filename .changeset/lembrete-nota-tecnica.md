---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/notifier': minor
---

Novo evento `TECHNICAL_NOTE_REMINDER`: o lembrete de que faltam poucos dias para a data de homologação ou de produção de uma Nota Técnica. O contracts passa a trazer a leitura dessas datas, que antes ficava só no site: `agendaNotes`, `noteEntries`, `rolloutDate`, `rolloutDates`, `exactRolloutDate`, `compareAgendaEntries`, `agendaDocumentLabel`, `AGENDA_KIND_LABEL`, `MONTH_NAMES` e `MONTH_ABBREVIATIONS`, também na entrada `lite`. O notifier escreve o lembrete em todos os canais ("NF-e e NFC-e, NT 2026.011 v1.10 entra em produção em 11/01/2027 (daqui a 7 dias)"), com o link da NT e uma linha a mais quando um aviso do portal mexe nas datas dela; o `pendingToRetry` só tenta de novo o lembrete no mesmo dia de Brasília. Quem filtra com `NOTIFY_EVENTS` recebe o lembrete só se incluir o tipo novo.
