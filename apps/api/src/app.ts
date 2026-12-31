import { existsSync } from 'node:fs';
import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import { SummaryService } from './services/SummaryService.js';
import { UptimeCalculator } from './services/UptimeCalculator.js';
import { registerBadgeRoute } from './routes/badgeRoute.js';
import { registerMetricsRoute } from './routes/metricsRoute.js';
import { registerNfseRoutes } from './routes/nfseRoutes.js';
import { registerStatusRoutes } from './routes/statusRoutes.js';
import { registerStreamRoutes } from './routes/streamRoutes.js';
import type { NfseStore } from './store/NfseStore.js';
import type { StatusStore } from './store/StatusStore.js';
import type { StatusBroadcaster } from './realtime/StatusBroadcaster.js';

export interface BuildAppDeps {
  readonly store: StatusStore;
  /** A NFS-e Nacional medida pela instalação; sem ela, as rotas da NFS-e respondem 404. */
  readonly nfseStore?: NfseStore;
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
 * As rotas que leem o Redis, em `/api/`, em `/data/` e o `/metrics`. Os arquivos do dashboard saem todos
 * da rota curinga do `fastifyStatic`, e não contam.
 *
 * Recebe a rota que o Fastify casou, e não a URL crua: `/%61pi/v1/status` também
 * chega em `/api/v1/status`, e pela URL crua passaria sem limite.
 */
function isApiRoute(routeUrl: string | undefined): boolean {
  return routeUrl !== undefined && /^\/((api|data)\/|metrics$)/.test(routeUrl);
}

/**
 * Monta a instância Fastify com as rotas, sem efeitos colaterais de rede.
 * Mantido separado do `server.ts` para permitir testes com `app.inject()`.
 */
export async function buildApp(deps: BuildAppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: deps.trustProxy ?? false,
    // `/api/v1/status/` é o mesmo que sem a barra, como no Worker.
    routerOptions: { ignoreTrailingSlash: true },
  });
  await app.register(cors, { origin: true });

  // A política de conteúdo (CSP) já vem no HTML. Nenhum destes impede o /embed.html de abrir
  // dentro de outras páginas, que é para o que ele serve.
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  });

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

  if (deps.nfseStore) {
    registerNfseRoutes(app, deps.nfseStore);
  }

  registerMetricsRoute(app, deps.store);
  registerBadgeRoute(app, deps.store);

  if (deps.broadcaster) {
    registerStreamRoutes(app, { broadcaster: deps.broadcaster });
  }

  // Em produção, serve o dashboard buildado como SPA (fallback para index.html).
  if (deps.webDistDir && existsSync(deps.webDistDir)) {
    await app.register(fastifyStatic, { root: deps.webDistDir });
    app.setNotFoundHandler((request, reply) => {
      const path = request.url.split('?', 1)[0]!;
      // Só uma página do site cai no index.html, e nenhuma tem ponto no endereço. Um arquivo
      // que não existe (o RSS, um JSON, um script antigo) responde 404, e não o HTML com 200.
      const isPage =
        (request.method === 'GET' || request.method === 'HEAD') &&
        !/^\/(api|data)(\/|$)|\.|%2e/i.test(path);
      if (!isPage) {
        return reply.code(404).send({ message: 'endereço não encontrado' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
