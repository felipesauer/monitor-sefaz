import { z } from 'zod';
import {
  compactHistorySchema,
  historyPeriodSchema,
  historyResponseSchema,
  statusSnapshotSchema,
  summarySchema,
} from '@monitor-sefaz/contracts';

/** A UF do selo, no caminho. */
const badgeUf = {
  name: 'uf',
  in: 'path',
  required: true,
  description: 'Sigla da UF (MT, SP...).',
  schema: { type: 'string', pattern: '^[A-Za-z]{2}$', examples: ['MT'] },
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
          summary: 'Snapshot atual de todos os serviços',
          responses: {
            '200': json('Estado de cada serviço na última coleta.', 'StatusSnapshot'),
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
            '503': failure('Ainda não há coleta gravada.'),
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
            'Recebe mensagens JSON-RPC 2.0 e oferece oito ferramentas só de leitura: status ' +
            'e disponibilidade por UF e documento, ocorrências recentes, mudanças previstas ' +
            'do BP-e, linha do tempo de um assunto, notícias, a ' +
            'manutenção do SVRS e o estado da NFS-e Nacional. ' +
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
