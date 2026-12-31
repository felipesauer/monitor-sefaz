import { z } from 'zod';
import {
  compactHistorySchema,
  documentTypeSchema,
  historyPeriodSchema,
  historyResponseSchema,
  INCIDENT_ARCHIVE_RETENTION_DAYS,
  incidentArchiveSchema,
  newsFileSchema,
  nfseFileSchema,
  statusSnapshotSchema,
  summarySchema,
  UPTIME_DAILY_RETENTION_DAYS,
  uptimePeriodSchema,
} from '@monitor-sefaz/contracts';

/** A UF do selo, no caminho. */
const badgeUf = {
  name: 'uf',
  in: 'path',
  required: true,
  description: 'Sigla da UF (MT, SP...).',
  schema: { type: 'string', pattern: '^[A-Za-z]{2}$', examples: ['MT'] },
} as const;

/** Os filtros por estado e por documento, na query. */
const ufFilter = {
  name: 'uf',
  in: 'query',
  required: false,
  description: 'Só os serviços deste estado (MT, sp...), ou de vários, separados por vírgula.',
  schema: {
    type: 'string',
    pattern: '^\\s*[A-Za-z]{2}\\s*(,\\s*[A-Za-z]{2}\\s*)*$',
    examples: ['MT', 'SP,MG'],
  },
} as const;
const documentFilter = {
  name: 'document',
  in: 'query',
  required: false,
  description:
    'Só este documento, sem diferenciar maiúsculas nem hífen (NFe, nf-e...), ou vários, ' +
    'separados por vírgula.',
  schema: { type: 'string', examples: [...documentTypeSchema.options, 'NFe,CTe'] },
} as const;

/** Resposta do selo: uma imagem SVG. */
const svg = {
  description: 'O selo, em SVG.',
  content: { 'image/svg+xml': { schema: { type: 'string' } } },
} as const;

/**
 * Descrição OpenAPI 3.1 da API pública que o Cloudflare Worker serve. Os
 * schemas saem dos mesmos zod de `contracts` que o Worker e o painel usam,
 * então o documento não descola do que a API responde. Publicado pelo
 * prerender em `openapi.json`, na raiz do site.
 */
export function renderOpenApi(apiBaseUrl: string | undefined, siteUrl: string): string {
  const schema = (s: z.ZodType) => z.toJSONSchema(s, { target: 'draft-2020-12', io: 'output' });
  const json = (description: string, ref: string) => ({
    description,
    content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } },
  });
  const failure = (description: string) => json(description, 'Error');
  const base = apiBaseUrl?.trim().replace(/\/+$/, '');

  const doc = {
    openapi: '3.1.0',
    info: {
      title: 'Monitor SEFAZ: API pública',
      version: '1',
      summary: 'Disponibilidade dos webservices da SEFAZ nas 27 UFs, sem autenticação.',
      description:
        'Serve a última coleta (feita a cada ~5 min) e o histórico de 72 h. Sem autenticação ' +
        'e com CORS aberto. Cada resposta pode estar até 1 minuto atrás da última coleta. ' +
        'O mesmo Worker serve, fora de /api/v1, o servidor MCP em POST /mcp, para ' +
        'assistentes de IA (Claude, ChatGPT e outros). ' +
        `Painel: ${siteUrl}`,
      license: { name: 'MIT', identifier: 'MIT' },
    },
    ...(base ? { servers: [{ url: `${base}/api/v1` }] } : {}),
    externalDocs: {
      description: 'Servidor MCP e exemplos de uso',
      url: 'https://github.com/felipesauer/monitor-sefaz/tree/main/packages/mcp#readme',
    },
    paths: {
      '/status': {
        get: {
          summary: 'Snapshot atual dos serviços',
          description:
            'Todos os serviços, ou só os do estado e do documento pedidos. Um documento que não ' +
            'tem fonte pública naquele estado vem com a lista `services` vazia.',
          parameters: [ufFilter, documentFilter],
          responses: {
            '200': json('Estado de cada serviço na última coleta.', 'StatusSnapshot'),
            '400': failure('Estado ou documento que não existe, ou filtro com outro nome.'),
            '503': failure('Ainda não há coleta gravada.'),
          },
        },
      },
      '/summary': {
        get: {
          summary: 'Resumo agregado',
          description:
            'Disponibilidade, serviços no ar e com problema, por documento e autorizador.',
          responses: {
            '200': json('Resumo da última coleta.', 'Summary'),
            '400': failure('Filtro: o resumo é o do país inteiro.'),
            '503': failure('Ainda não há coleta gravada.'),
          },
        },
      },
      '/incidents': {
        get: {
          summary: 'Quedas e instabilidades de até 90 dias',
          description:
            'Cada item de `runs` é um trecho seguido de leituras com problema de um serviço. ' +
            'Quando um autorizador atende vários estados, a mesma queda aparece uma vez por ' +
            'estado. `end` nulo: ainda não voltou. `lastReadAt`: o serviço deixou de ser lido ' +
            'no meio, e ninguém viu a volta. `since` diz desde quando há registro.',
          parameters: [
            ufFilter,
            documentFilter,
            {
              name: 'days',
              in: 'query',
              required: false,
              description:
                'Só o que toca os últimos dias, inclusive a queda que começou antes e acabou no ' +
                'período. Sem ele, os 90 dias.',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: INCIDENT_ARCHIVE_RETENTION_DAYS,
                examples: [7],
              },
            },
          ],
          responses: {
            '200': json('As ocorrências registradas.', 'IncidentArchive'),
            '400': failure(
              'Estado ou documento que não existe, dias fora de 1 a 90, ou filtro com outro nome.'
            ),
            '502': failure('O arquivo publicado no site não pôde ser lido agora.'),
          },
        },
      },
      '/uptime': {
        get: {
          summary: 'Disponibilidade por mês ou nos últimos dias',
          description:
            'De cada serviço, as leituras no ar, as leituras com dado e a porcentagem, com a mesma ' +
            'conta do relatório do site. No ar inclui a contingência, e a leitura sem dado não ' +
            'entra. Sem `month` nem `days`, o mês em andamento. Confira `complete`: `false` diz que ' +
            'parte do período não foi medida, e `since`, desde quando há medida.',
          parameters: [
            {
              name: 'month',
              in: 'query',
              required: false,
              description: 'O mês, no horário de Brasília. Não vale junto com `days`.',
              schema: {
                type: 'string',
                pattern: '^\\d{4}-(0[1-9]|1[0-2])$',
                examples: ['2026-12'],
              },
            },
            {
              name: 'days',
              in: 'query',
              required: false,
              description: 'Os últimos dias, contando hoje. Não vale junto com `month`.',
              schema: {
                type: 'integer',
                minimum: 1,
                maximum: UPTIME_DAILY_RETENTION_DAYS,
                examples: [30],
              },
            },
            ufFilter,
            documentFilter,
          ],
          responses: {
            '200': json(
              'A disponibilidade de cada serviço com leitura no período.',
              'UptimePeriod'
            ),
            '400': failure(
              'Mês, dias, estado ou documento inválido, `month` junto com `days`, ou filtro com ' +
                'outro nome.'
            ),
            '404': failure('Nenhum dia do período foi medido.'),
            '502': failure('O arquivo publicado no site não pôde ser lido agora.'),
          },
        },
      },
      '/news': {
        get: {
          summary: 'Notas Técnicas, Informes Técnicos e outras publicações oficiais',
          description: 'Da mais recente à mais antiga, com o link da fonte oficial.',
          parameters: [documentFilter],
          responses: {
            '200': json('As publicações.', 'NewsFile'),
            '400': failure('Documento que não existe, ou filtro por estado.'),
            '502': failure('O arquivo publicado no site não pôde ser lido agora.'),
          },
        },
      },
      '/nfse': {
        get: {
          summary: 'Estado da NFS-e Nacional',
          description:
            'As APIs da NFS-e Nacional (a Sefin, que emite, e o ADN, que distribui), em produção e ' +
            'em produção restrita, o ambiente de testes. `unread`: a última rodada ficou sem ' +
            'leitura da API, e `status` repete a anterior. `incidents` traz as quedas de produção ' +
            'dos últimos 7 dias. É uma só para o país: não há filtro.',
          responses: {
            '200': json('Cada API, com a última medição.', 'NfseFile'),
            '400': failure('Filtro por estado ou por documento.'),
            '502': failure('O arquivo publicado no site não pôde ser lido agora.'),
          },
        },
      },
      '/history': {
        get: {
          summary: 'Histórico compacto de 72 h de todos os serviços',
          description:
            'Estados em run-length (um segmento por mudança) e latência média por hora. ' +
            'É o formato que o painel expande no navegador.',
          responses: {
            '200': json('Histórico compacto.', 'CompactHistory'),
            '400': failure('Filtro: o histórico traz todos os serviços.'),
            '503': failure('Ainda não há coleta gravada.'),
          },
        },
      },
      '/services/{id}/history': {
        get: {
          summary: 'Série de um serviço',
          parameters: [
            {
              name: 'id',
              in: 'path',
              required: true,
              description:
                'Documento e UF, como `NFe:SP` ou `CTe:MG`, em maiúsculas ou minúsculas.',
              schema: { type: 'string', examples: ['NFe:SP'] },
            },
            {
              name: 'period',
              in: 'query',
              required: false,
              schema: { ...schema(historyPeriodSchema), default: '24h' },
            },
          ],
          responses: {
            '200': json('Pontos do serviço no período.', 'HistoryResponse'),
            '400': failure('Período fora da lista, ou identificador que não dá para ler.'),
            '404': failure('Serviço sem histórico.'),
            '502': failure('O histórico gravado está ilegível.'),
            '503': failure('Ainda não há coleta gravada.'),
          },
        },
      },
      '/health': {
        get: {
          summary: 'O Worker está no ar',
          responses: {
            '200': {
              description: 'Sempre `{"status":"ok"}`.',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { status: { const: 'ok' } },
                    required: ['status'],
                  },
                },
              },
            },
          },
        },
      },
      '/badge/{uf}.svg': {
        get: {
          summary: 'Selo SVG do estado',
          description:
            'Selo para README ou página interna: "SEFAZ-MT | no ar", com a cor do pior estado ' +
            'entre os documentos da UF na última leitura. Com a leitura de mais de 20 minutos ' +
            'atrás, ou seja, com a coleta parada, sai cinza e diz "desatualizado"; sem leitura, ' +
            '"sem dados". Fica em cache por 5 minutos.',
          parameters: [badgeUf],
          responses: { '200': svg, '404': failure('UF desconhecida.') },
        },
      },
      '/badge/nfse.svg': {
        get: {
          summary: 'Selo SVG da NFS-e Nacional',
          description:
            'O pior estado entre as APIs de produção da NFS-e Nacional (a Sefin e o ADN): "no ar", ' +
            '"lenta" ou "fora do ar". Com uma delas sem leitura, nunca diz "no ar". Desatualizado e ' +
            'sem dados, como nos outros selos.',
          responses: { '200': svg },
        },
      },
      '/badge/{documento}/{uf}.svg': {
        get: {
          summary: 'Selo SVG de um documento no estado',
          description:
            'O mesmo selo, só de um documento: `/badge/nfe/MT.svg`, `/badge/cte/SP.svg`.',
          parameters: [
            {
              name: 'documento',
              in: 'path',
              required: true,
              description:
                'O documento, sem diferenciar maiúsculas nem hífen (nfe, NF-e, nfce, cte...).',
              schema: { type: 'string', examples: ['nfe', 'nfce', 'cte', 'mdfe'] },
            },
            badgeUf,
          ],
          responses: { '200': svg, '404': failure('UF ou documento desconhecido.') },
        },
      },
      '/mcp': {
        // O MCP fica na raiz do Worker, não em /api/v1.
        ...(base ? { servers: [{ url: base }] } : {}),
        post: {
          summary: 'Servidor MCP (Model Context Protocol)',
          description:
            'Endpoint MCP no transporte HTTP (Streamable HTTP, sem sessão e sem autenticação). ' +
            'Recebe mensagens JSON-RPC 2.0 e oferece nove ferramentas só de leitura: status ' +
            'e disponibilidade por UF e documento, ocorrências recentes, mudanças previstas ' +
            'de cada documento, linha do tempo de um assunto, notícias, a ' +
            'manutenção do SVRS, o estado das APIs da NFS-e Nacional e a adesão dos municípios. ' +
            'Para conectar no ' +
            'Claude Code: `claude mcp add --transport http monitor-sefaz <URL do Worker>/mcp`.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  description: 'Mensagem JSON-RPC 2.0 do protocolo MCP.',
                  properties: {
                    jsonrpc: { const: '2.0' },
                    id: { type: ['string', 'integer'] },
                    method: {
                      type: 'string',
                      examples: ['initialize', 'tools/list', 'tools/call'],
                    },
                    params: { type: 'object' },
                  },
                  required: ['jsonrpc', 'method'],
                },
              },
            },
          },
          responses: {
            '200': { description: 'Resposta JSON-RPC 2.0 do servidor MCP.' },
            '202': { description: 'Notificação recebida, sem resposta.' },
          },
        },
      },
    },
    components: {
      schemas: {
        StatusSnapshot: schema(statusSnapshotSchema),
        Summary: schema(summarySchema),
        CompactHistory: schema(compactHistorySchema),
        HistoryResponse: schema(historyResponseSchema),
        IncidentArchive: schema(incidentArchiveSchema),
        NewsFile: schema(newsFileSchema),
        NfseFile: schema(nfseFileSchema),
        UptimePeriod: schema(uptimePeriodSchema),
        Error: {
          type: 'object',
          properties: { error: { type: 'string' } },
          required: ['error'],
        },
      },
    },
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}
