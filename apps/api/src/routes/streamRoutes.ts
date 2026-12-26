import type { OutgoingHttpHeaders, ServerResponse } from 'node:http';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { statusQuerySchema } from '@monitor-sefaz/contracts';
import { queryOf } from './query.js';
import type { StatusBroadcaster } from '../realtime/StatusBroadcaster.js';

export interface StreamRoutesDeps {
  readonly broadcaster: StatusBroadcaster;
  /** Intervalo do heartbeat para manter a conexão viva (ms). */
  readonly heartbeatMs?: number;
  /** Teto de conexões abertas ao mesmo tempo por IP. */
  readonly maxPerIp?: number;
}

/**
 * Teto padrão por IP. Cada conexão fica aberta e ocupa memória até o cliente sair, e o
 * limite de requisições por minuto não a enxerga. Folgado para um escritório atrás de um
 * IP só.
 */
export const MAX_STREAMS_PER_IP = 20;

/** Headers que o Fastify poria na resposta, sem os vazios, que o `writeHead` recusa. */
function definedHeaders(reply: FastifyReply): OutgoingHttpHeaders {
  return Object.fromEntries(Object.entries(reply.getHeaders()).filter(([, v]) => v !== undefined));
}

/**
 * Registra o endpoint SSE de tempo real. Cada cliente recebe apenas os deltas
 * do ambiente que pediu. Um heartbeat periódico (comentário SSE) evita que
 * proxies fechem a conexão ociosa. As conexões abertas são encerradas quando a API
 * fecha: sem isso, o `app.close()` espera por elas até o Docker matar o processo.
 */
export function registerStreamRoutes(app: FastifyInstance, deps: StreamRoutesDeps): void {
  const heartbeatMs = deps.heartbeatMs ?? 25_000;
  const maxPerIp = deps.maxPerIp ?? MAX_STREAMS_PER_IP;
  /** Conexões abertas e o IP de cada uma. */
  const open = new Map<ServerResponse, string>();

  // No `onClose` seria tarde: ele só roda depois que o servidor esvazia as conexões.
  app.addHook('preClose', async () => {
    for (const response of open.keys()) response.end();
  });

  // Sem o HEAD que o Fastify cria sozinho: ele abriria um fluxo que nunca termina.
  app.get('/api/v1/stream', { exposeHeadRoute: false }, (request, reply) => {
    const env = statusQuerySchema.parse(queryOf(request)).env;

    const fromIp = [...open.values()].filter((ip) => ip === request.ip).length;
    if (fromIp >= maxPerIp) {
      return reply.code(429).send({ message: `Limite de ${maxPerIp} conexões por IP` });
    }

    // Escrever direto na resposta pula os headers que os plugins puseram no `reply`, e
    // sem os do CORS o navegador bloqueia o EventSource de outra origem.
    reply.raw.writeHead(200, {
      ...definedHeaders(reply),
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    open.set(reply.raw, request.ip);
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ environment: env })}\n\n`);

    const unsubscribe = deps.broadcaster.subscribe((payload) => {
      if (payload.environment !== env || payload.services.length === 0) {
        return;
      }
      reply.raw.write(`event: update\ndata: ${JSON.stringify(payload.services)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      reply.raw.write(': ping\n\n');
    }, heartbeatMs);

    request.raw.on('close', () => {
      open.delete(reply.raw);
      clearInterval(heartbeat);
      unsubscribe();
    });
  });
}
