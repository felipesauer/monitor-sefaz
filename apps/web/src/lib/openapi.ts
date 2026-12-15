import { z } from 'zod';
import {
  compactHistorySchema,
  historyPeriodSchema,
  historyResponseSchema,
  statusSnapshotSchema,
  summarySchema,
} from '@monitor-sefaz/contracts';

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
        `Painel: ${siteUrl}`,
      license: { name: 'MIT', identifier: 'MIT' },
    },
    ...(base ? { servers: [{ url: `${base}/api/v1` }] } : {}),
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
              description: 'Documento e UF, como `NFe:SP` ou `CTe:MG`.',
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
            '404': failure('Serviço sem histórico.'),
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
