import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { SummaryService } from './services/SummaryService.js';
import { UptimeCalculator } from './services/UptimeCalculator.js';
import { registerStatusRoutes } from './routes/statusRoutes.js';
import { registerStreamRoutes } from './routes/streamRoutes.js';
import type { StatusStore } from './store/StatusStore.js';
import type { StatusBroadcaster } from './realtime/StatusBroadcaster.js';

export interface BuildAppDeps {
  readonly store: StatusStore;
  /** Broadcaster de tempo real; quando ausente, a rota SSE não é registrada. */
  readonly broadcaster?: StatusBroadcaster;
  /** Máximo de requisições por minuto por IP. 0 desativa o rate limit. */
  readonly rateLimitMax?: number;
  /** Proxies reversos confiáveis (`parseTrustProxy`); sem isso, vale o IP da conexão. */
  readonly trustProxy?: string | false;
  /** Diretório do front buildado a servir como estático (produção). */
  readonly webDistDir?: string;
  readonly logger?: boolean;
}

/**
 * As rotas que leem o Redis, em `/api/` e em `/data/`. Os arquivos do dashboard saem todos
 * da rota curinga do `fastifyStatic`, e não contam.
 *
 * Recebe a rota que o Fastify casou, e não a URL crua: `/%61pi/v1/status` também
 * chega em `/api/v1/status`, e pela URL crua passaria sem limite.
 */
function isApiRoute(routeUrl: string | undefined): boolean {
  return routeUrl !== undefined && /^\/(api|data)\//.test(routeUrl);
}

/**
 * Monta a instância Fastify com as rotas, sem efeitos colaterais de rede.
 * Mantido separado do `server.ts` para permitir testes com `app.inject()`.
 */
export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.logger ?? false, trustProxy: deps.trustProxy ?? false });
  await app.register(cors, { origin: true });

  // Parâmetro recusado pelos schemas é erro de quem pediu (400), não da API. Os
  // outros erros seguem para o tratamento padrão do Fastify.
  app.setErrorHandler((error, _request, reply) => {
    if (!(error instanceof ZodError)) {
      return reply.send(error);
    }
    return reply.code(400).send({
      message: 'Parâmetro inválido',
      issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  });

  if (deps.rateLimitMax && deps.rateLimitMax > 0) {
    await app.register(rateLimit, {
      max: deps.rateLimitMax,
      timeWindow: '1 minute',
      // Aplica o limite apenas às rotas de API; arquivos estáticos do dashboard
      // (fontes, scripts, bandeiras e fallback SPA) não devem consumir a cota.
      allowList: (request) => !isApiRoute(request.routeOptions.url),
    });
  }

  registerStatusRoutes(app, {
    store: deps.store,
    summaryService: new SummaryService(),
    uptimeCalculator: new UptimeCalculator(),
  });

  if (deps.broadcaster) {
    registerStreamRoutes(app, { broadcaster: deps.broadcaster });
  }

  // Em produção, serve o dashboard buildado como SPA (fallback para index.html).
  if (deps.webDistDir && existsSync(deps.webDistDir)) {
    await app.register(fastifyStatic, { root: deps.webDistDir });
    app.setNotFoundHandler((request, reply) => {
      // Um JSON que esta API não serve não pode virar o index.html com 200.
      if (request.url.startsWith('/api') || request.url.startsWith('/data/')) {
        return reply.code(404).send({ message: 'Not found' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
