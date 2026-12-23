---
'@monitor-sefaz/mcp': minor
---

Ferramenta nova, `get_sefaz_uptime`: a disponibilidade da SEFAZ em porcentagem num mês (`AAAA-MM`) ou nos últimos dias (até 180), por UF e documento, com as leituras no ar e no total. Quem implementa `DataSource` precisa dos métodos novos `uptimeDaily()` e `monthlyReports()`.
