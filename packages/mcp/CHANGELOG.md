# @monitor-sefaz/mcp

## 0.1.0

### Minor Changes

- 0fb1c28: Novo pacote: servidor MCP do Monitor SEFAZ. Com `npx -y @monitor-sefaz/mcp`, o Claude Desktop, o Claude Code, o Cursor e outros assistentes respondem se a SEFAZ de uma UF está no ar, listam as quedas recentes, as últimas Notas Técnicas e a janela de manutenção do SVRS. Sem dependências; exporta também o tratador HTTP (`handleMcpHttp`) que o Worker usa em `/mcp`.
