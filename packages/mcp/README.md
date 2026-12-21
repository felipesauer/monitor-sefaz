# @monitor-sefaz/mcp

Servidor [MCP](https://modelcontextprotocol.io/) do [Monitor SEFAZ](https://felipesauer.github.io/monitor-sefaz/):
com ele, o Claude, o ChatGPT, o Cursor e outros assistentes respondem "a SEFAZ-MT está no
ar?" com os dados do monitor, atualizados a cada 5 minutos. Sem chave e sem cadastro.

## Ferramentas

| Ferramenta             | Responde                                                                                                                                                                                 |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_sefaz_status`     | O estado de cada documento numa UF, ou, sem UF, o que está fora do normal no Brasil                                                                                                      |
| `list_sefaz_incidents` | Quedas e instabilidades dos últimos dias (até 90), com início, fim e duração                                                                                                             |
| `list_sefaz_changes`   | O que vai mudar e quando: prazo de homologação e produção, eventos, rejeições e em que a Nota Técnica mexe (só BP-e)                                                                     |
| `get_sefaz_situation`  | O que vale para um documento numa data: NTs em produção, só em homologação e previstas, obrigatoriedade e as publicações recentes que podem mudar isso, por assunto e por força da fonte |
| `list_sefaz_news`      | Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias, com busca por palavra, período e reforma tributária                                                                        |
| `get_svrs_maintenance` | A janela de manutenção do SVRS (domingos, 7h às 9h), a próxima data, os avisos de parada e o link do calendário                                                                          |

Exemplos do que perguntar:

- "O que entra em produção no BP-e nos próximos 2 meses?"
- "Tem mudança que pode quebrar a minha integração do BP-e? E o que mexe em imposto?"
- "Mostra tudo da NT 2026.006."
- "O que vale para o BP-e em 1º de janeiro de 2027? Tem algo que pode mudar isso?"
- "O BP-e caiu no Rio de Janeiro esta semana?"
- "O que saiu sobre split payment no último mês?"

Todas só leem. Os horários das respostas estão no fuso de Brasília.

**O que as respostas não afirmam.** Serviço sem leitura aparece como "sem leitura", e não como no ar.
Quando o registro de ocorrências não cobre o período pedido, a resposta diz desde quando ele vale. As
datas são as previstas na Nota Técnica, e o portal pode adiar por aviso. "Mexe em imposto ou valor"
classifica o texto da NT e não calcula custo. Não há fonte de manutenção programada dos
autorizadores próprios (o BP-e de MG, MS, MT, PR e SP, por exemplo).

Parâmetro que a ferramenta não tem volta como erro, com os nomes aceitos.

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
