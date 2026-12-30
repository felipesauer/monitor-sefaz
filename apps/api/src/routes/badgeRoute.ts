import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  BADGE_MAX_AGE_SECONDS,
  badgeOf,
  parseBadgePath,
  renderBadgeSvg,
  statusQuerySchema,
  type BadgeRound,
} from '@monitor-sefaz/contracts';
import type { StatusStore } from '../store/StatusStore.js';
import { queryOf } from './query.js';

/** O selo sem leitura fica menos tempo guardado, para voltar logo ao normal. */
const UNREAD_MAX_AGE_SECONDS = 60;

/**
 * `/badge/MT.svg` e `/badge/nfe/MT.svg`: o selo com a última rodada, igual ao da API pública.
 * Quem pede é uma tag de imagem: com o Redis fora ou sem rodada gravada, o selo sai "sem
 * dados", e não um erro, que apareceria como imagem quebrada.
 */
export function registerBadgeRoute(app: FastifyInstance, store: StatusStore): void {
  const getBadge = async (request: FastifyRequest, reply: FastifyReply) => {
    const { env } = statusQuerySchema.parse(queryOf(request));
    const path = request.url.split('?', 1)[0]!.replace(/\/$/, '');
    const badge = parseBadgePath(path);
    if (badge === null) return reply.code(404).send({ message: 'endereço não encontrado' });
    if (typeof badge === 'string') return reply.code(404).send({ message: badge });

    let round: BadgeRound | null = null;
    try {
      const at = await store.getLastRoundAt(env);
      if (at !== null) round = { at, services: await store.getSnapshot(env) };
    } catch (err) {
      request.log.error(err, 'Selo sem o Redis');
    }
    const { label, state } = badgeOf(badge, round);
    const maxAge = round ? BADGE_MAX_AGE_SECONDS : UNREAD_MAX_AGE_SECONDS;
    reply.type('image/svg+xml; charset=utf-8').header('Cache-Control', `public, max-age=${maxAge}`);
    return renderBadgeSvg(label, state);
  };
  app.get('/api/v1/badge/:file', getBadge);
  app.get('/api/v1/badge/:document/:file', getBadge);
}
