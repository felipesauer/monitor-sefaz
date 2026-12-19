# @monitor-sefaz/mcp

Servidor [MCP](https://modelcontextprotocol.io/) do [Monitor SEFAZ](https://felipesauer.github.io/monitor-sefaz/):
com ele, o Claude, o ChatGPT, o Cursor e outros assistentes respondem "a SEFAZ-MT está no
ar?" com os dados do monitor, atualizados a cada 5 minutos. Sem chave e sem cadastro.

## Ferramentas

| Ferramenta             | Responde                                                                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `get_sefaz_status`     | O estado de cada documento numa UF, ou, sem UF, o que está fora do normal no Brasil                                        |
| `list_sefaz_incidents` | Quedas e instabilidades dos últimos dias (até 90), com início, fim e duração                                               |
| `list_sefaz_news`      | As últimas Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias da Receita, com a data de produção das NTs do BP-e |
| `get_svrs_maintenance` | A janela de manutenção do SVRS (domingos, 7h às 9h), a próxima data e o link do calendário                                 |

Todas só leem. Os horários das respostas estão no fuso de Brasília.

## Servidor remoto (ChatGPT, Claude na web)

O Worker do monitor serve o mesmo servidor em
`https://monitor-sefaz.felipe-sauer77.workers.dev/mcp` (HTTP, sem autenticação). Não precisa
instalar nada:

- **Claude** (claude.ai e app): em Configurações, Conectores, adicione um conector
  personalizado com esse endereço.
- **ChatGPT**: com o modo desenvolvedor ligado, crie um conector com esse endereço e sem
  autenticação.
- **Claude Code**:

      claude mcp add --transport http monitor-sefaz https://monitor-sefaz.felipe-sauer77.workers.dev/mcp

## Servidor local (stdio)

Para clientes que abrem o servidor como um processo no computador. Requer Node 20 ou mais novo.

**Claude Desktop**, **Cursor** e afins, no arquivo de configuração de servidores MCP:

```json
{
  "mcpServers": {
    "monitor-sefaz": {
      "command": "npx",
      "args": ["-y", "@monitor-sefaz/mcp"]
    }
  }
}
```

**Claude Code**:

    claude mcp add monitor-sefaz -- npx -y @monitor-sefaz/mcp

O servidor local lê os JSONs que o site publica (`data/status.json`, `data/incidents.json`,
`data/news.json`) e guarda cada um por 1 minuto. Para ler de outra instância do Monitor
SEFAZ, passe `--url <site>` ou defina `MONITOR_SEFAZ_URL`.

## Uso como biblioteca

O tratador das mensagens não depende do transporte, e o pacote não tem dependências:

```ts
import { createMcpServer, handleMcpHttp, siteDataSource } from '@monitor-sefaz/mcp';

const server = createMcpServer({ data: siteDataSource(), version: '1.0.0' });
// Num handler HTTP (Workers, Deno, Bun, Node 20+):
export default { fetch: (request: Request) => handleMcpHttp(request, server) };
```

## Licença

[MIT](LICENSE) © Felipe Sauer
