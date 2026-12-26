import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  expandAllSeries,
  historyQuerySchema,
  LATENCY_BUCKET_MS,
  normalizeServiceId,
  statusListQuerySchema,
  statusQuerySchema,
  type EnvironmentValue,
  type HistoryPeriod,
  type HistoryPointDTO,
  type StatusListQuery,
} from '@monitor-sefaz/contracts';
import type { StatusStore } from '../store/StatusStore.js';
import { lastRound } from './lastRound.js';
import { queryOf } from './query.js';
import { RoundHistoryService } from '../services/RoundHistoryService.js';
import { SummaryService } from '../services/SummaryService.js';
import { UptimeCalculator } from '../services/UptimeCalculator.js';

const UNKNOWN_SERVICE = { message: 'Serviço não encontrado' };

export interface StatusRoutesDeps {
  readonly store: StatusStore;
  readonly summaryService: SummaryService;
  readonly uptimeCalculator: UptimeCalculator;
}

/** O serviço está no que `?uf=` e `?document=` pedem? Sem filtro, todos estão. */
function isWanted(query: StatusListQuery, document: string, uf: string): boolean {
  const documents: readonly string[] | undefined = query.document;
  return (documents?.includes(document) ?? true) && (query.uf?.includes(uf) ?? true);
}

/**
 * Registra as rotas de leitura de status. Toda validação de query/params usa os
 * schemas Zod de `@monitor-sefaz/contracts`, garantindo contrato único API↔Web.
 */
export function registerStatusRoutes(app: FastifyInstance, deps: StatusRoutesDeps): void {
  const { store, summaryService, uptimeCalculator } = deps;
  const roundHistory = new RoundHistoryService(store, uptimeCalculator);

  // Prova de vida: o processo responde, com ou sem o Redis.
  app.get('/api/v1/health', async () => ({ status: 'ok' }));

  // Prontidão: a API consegue servir. É a que o HEALTHCHECK da imagem usa.
  app.get('/api/v1/ready', async () => {
    await store.ping();
    return { status: 'ok' };
  });

  const getStatus = async (request: FastifyRequest) => {
    const query = statusListQuerySchema.parse(queryOf(request, ['uf', 'document']));
    const at = await lastRound(store, query.env);
    const all = await store.getSnapshot(query.env);
    const services = all.filter((s) => isWanted(query, s.document, s.uf));
    return {
      environment: query.env,
      generatedAt: new Date(at).toISOString(),
      services,
    };
  };
  app.get('/api/v1/status', getStatus);

  app.get<{ Params: { document: string; uf: string } }>(
    '/api/v1/status/:document/:uf',
    async (request, reply) => {
      const env = statusQuerySchema.parse(queryOf(request)).env;
      const id = normalizeServiceId(`${request.params.document}:${request.params.uf}`);
      const service = await store.getService(env, id);
      if (!service) {
        return reply.code(404).send(UNKNOWN_SERVICE);
      }
      return service;
    }
  );

  const getSummary = async (request: FastifyRequest) => {
    const env: EnvironmentValue = statusQuerySchema.parse(queryOf(request)).env;
    const at = await lastRound(store, env);
    const services = await store.getSnapshot(env);
    return summaryService.build(env, services, new Date(at).toISOString());
  };
  app.get('/api/v1/summary', getSummary);

  /** As 72 h de todos os serviços no formato compacto, o mesmo do `/history` do Worker. */
  const getHistory = async (request: FastifyRequest) => {
    const env = statusQuerySchema.parse(queryOf(request)).env;
    return (await roundHistory.forRound(env, await lastRound(store, env))).history;
  };
  app.get('/api/v1/history', getHistory);

  // Os arquivos que o site oficial lê da coleta do Actions não vão na imagem: seriam os
  // de quando ela foi compilada. O painel e o /embed.html recebem estes, do Redis.
  app.get('/data/status.json', getStatus);
  app.get('/data/summary.json', getSummary);
  app.get('/data/history-compact.json', getHistory);
  app.get('/data/history.json', async (request) => {
    const history = await getHistory(request);
    // Um ponto por hora, a mesma resolução do arquivo do site oficial.
    return {
      updatedAt: history.updatedAt,
      series: expandAllSeries(history, { stepMs: LATENCY_BUCKET_MS }),
    };
  });

  /**
   * A série de um serviço no período pedido, ou `null` se ele não tem nenhuma leitura
   * guardada: sem isso, um id errado parecia um serviço com 0% de disponibilidade.
   */
  const readSeries = async (
    request: FastifyRequest<{ Params: { id: string } }>
  ): Promise<{ id: string; period: HistoryPeriod; points: HistoryPointDTO[] } | null> => {
    const { env, period } = historyQuerySchema.parse(queryOf(request, ['period']));
    const id = normalizeServiceId(request.params.id);
    await lastRound(store, env);
    const points = await store.getHistory(env, id, period);
    // Conhecido, mas sem leitura no período: a série é vazia, e não um 404.
    const known = points.length > 0 || (await store.getHistory(env, id, '72h')).length > 0;
    return known ? { id, period, points } : null;
  };

  app.get<{ Params: { id: string } }>('/api/v1/services/:id/history', async (request, reply) => {
    return (await readSeries(request)) ?? reply.code(404).send(UNKNOWN_SERVICE);
  });

  app.get<{ Params: { id: string } }>('/api/v1/services/:id/uptime', async (request, reply) => {
    const series = await readSeries(request);
    if (!series) return reply.code(404).send(UNKNOWN_SERVICE);
    const { id, period, points } = series;
    return { id, period, ...uptimeCalculator.computeUptime(points) };
  });

  app.get('/api/v1/incidents', async (request) => {
    const asked = queryOf(request, ['uf', 'document', 'period']);
    const { env, period } = historyQuerySchema.parse(asked);
    const query = statusListQuerySchema.parse(asked);
    const { incidents } = await roundHistory.forRound(env, await lastRound(store, env));
    const wanted = incidents[period].filter(({ serviceId }) => {
      const [document = '', uf = ''] = serviceId.split(':');
      return isWanted(query, document, uf);
    });
    return { period, incidents: wanted };
  });
}
