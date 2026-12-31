# @monitor-sefaz/mcp

Servidor [MCP](https://modelcontextprotocol.io/) do [Monitor SEFAZ](https://felipesauer.github.io/monitor-sefaz/):
com ele, o Claude, o ChatGPT, o Cursor e outros assistentes respondem "a SEFAZ-MT está no
ar?" com os dados do monitor, atualizados a cada 5 minutos. Sem chave e sem cadastro.

## Ferramentas

| Ferramenta               | Responde                                                                                                                                                             |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_sefaz_status`       | O estado de cada documento numa UF, ou, sem UF, o que está fora do normal no Brasil                                                                                  |
| `list_sefaz_incidents`   | Quedas e instabilidades dos últimos dias (até 90), com início, fim e duração                                                                                         |
| `get_sefaz_uptime`       | A disponibilidade em porcentagem num mês (`AAAA-MM`) ou nos últimos dias (até 180), por UF e documento, com as leituras no ar e no total                             |
| `list_sefaz_changes`     | O que vai mudar e quando: prazo de homologação e produção de todos os documentos e, só no BP-e, eventos, rejeições e em que a Nota Técnica mexe                      |
| `get_sefaz_timeline`     | O que saiu sobre um documento, uma Nota Técnica ou um termo, e quando: as publicações agrupadas pela NT citada, em ordem de data, com fonte, tipo e link             |
| `list_sefaz_news`        | Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias, com busca por palavra, período e reforma tributária                                                    |
| `get_svrs_maintenance`   | A janela de manutenção do SVRS (domingos, 7h às 9h), o que o portal diz da próxima, as paradas anunciadas e o link do calendário                                     |
| `get_nfse_status`        | Se a NFS-e Nacional está no ar: a Sefin Nacional (emissão) e o ADN (consulta), com a disponibilidade e as quedas dos últimos 7 dias                                  |
| `find_nfse_municipality` | Se o município aderiu ao convênio, já opera pelo padrão nacional, desde quando e se habilitou o emissor. Inclui a data da lista oficial e todos os homônimos sem UF. |

Exemplos do que perguntar:

- "Qual foi a disponibilidade da NF-e de MT em novembro?"
- "O que entra em produção no BP-e nos próximos 2 meses?"
- "Quando a NT 2025.002 da NF-e entra em produção?"
- "Tem mudança que pode quebrar a minha integração do BP-e? E o que mexe em imposto?"
- "Mostra tudo da NT 2026.006."
- "O que saiu sobre a NT 2026.004 do BP-e, e quando?"
- "O BP-e caiu no Rio de Janeiro esta semana?"
- "O que saiu sobre split payment no último mês?"
- "A NFS-e Nacional está no ar?"
- "Bom Jesus já usa a NFS-e Nacional? E se for no Piauí?"

Todas só leem. Os horários das respostas estão no fuso de Brasília.

**O que as respostas não afirmam.** Serviço sem leitura aparece como "sem leitura" ou "sem dados", e
não como no ar nem fora do ar (`up: null`). Quando a coleta atrasa, a resposta diz a idade dos dados e
traz `stale: true`: depois de 20 minutos no status, nas ocorrências e na disponibilidade, e de 3 horas
nas publicações, que são buscadas de hora em hora. Nesse caso, ela não afirma que não houve queda.
Quando o registro de ocorrências não cobre o período pedido, a resposta diz desde quando ele vale. As
datas são as previstas na Nota Técnica, e o portal pode adiar por aviso. "Mexe em imposto ou valor"
classifica o texto da NT e não calcula custo. Não há fonte de manutenção programada dos
autorizadores próprios (o BP-e de MG, MS, MT, PR e SP, por exemplo).

A busca de municípios usa o nome completo (sem depender de acento, pontuação ou maiúsculas)
e uma UF opcional. Distingue convênio ativo de início futuro e de emissor habilitado; um
convênio não ativo pode ter uma data apenas prevista. A data da lista é informada mesmo quando
nenhum município é encontrado; ausência na lista não comprova a situação do município. Se
o monitor não consegue conferir a lista há mais de 21 dias, a resposta avisa.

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
`data/news.json`, `data/nfse-municipalities.json`, entre outros) e guarda cada um por 1 minuto. Para ler de outra instância do Monitor
SEFAZ, passe `--url <site>` ou defina `MONITOR_SEFAZ_URL`; com usuário e senha no endereço
(`https://usuario:senha@endereco`), eles vão só no cabeçalho da requisição.

Atrás de um proxy de empresa, ligue `NODE_USE_ENV_PROXY=1`: sem ela o Node ignora o `HTTPS_PROXY`,
mesmo que o `npx` consiga instalar. Funciona no Node 22.21 ou mais novo da linha 22, e do 24 em
diante. No arquivo de configuração, vai em `env`:

```json
{
  "mcpServers": {
    "monitor-sefaz": {
      "command": "npx",
      "args": ["-y", "@monitor-sefaz/mcp"],
      "env": { "NODE_USE_ENV_PROXY": "1", "HTTPS_PROXY": "http://proxy.empresa:3128" }
    }
  }
}
```

Cada leitura tem 10 segundos para responder. Um lote JSON-RPC aceita até 20 mensagens e, por HTTP, o
corpo vai até 64 KB.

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
