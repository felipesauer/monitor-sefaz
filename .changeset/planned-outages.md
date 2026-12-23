---
'@monitor-sefaz/contracts': minor
'@monitor-sefaz/core': minor
---

Paradas programadas que o SVRS anuncia. O `@monitor-sefaz/contracts` ganha o `maintenanceFileSchema` (o `maintenance.json` da coleta: as próximas paradas com data, os avisos sem data e o que o quadro "Janela de Manutenção" do portal diz do próximo domingo) e as funções `nextSvrsWindow`, `isWindowClear`, `freshWindow`, `outageSpan` e `upcomingOutages`, também na entrada `lite`. No `@monitor-sefaz/core`, o `parseSvrsMaintenanceWindow` lê esse quadro, o `parseSvrsPublications` devolve também quem publicou (`agency`), e o texto dos avisos não traz mais a folha de estilo colada do Word.
