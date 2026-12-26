import type { FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { findUnusedFilter, type FilterName } from '@monitor-sefaz/contracts';

/**
 * A query do pedido, recusada (400) se traz um filtro com outro nome ou que a rota não tem.
 * O `env` vale em todas.
 */
export function queryOf({ query }: FastifyRequest, accepted: readonly FilterName[] = []): unknown {
  const unused = findUnusedFilter(Object.keys(query as object), [...accepted, 'env']);
  if (!unused) return query;
  throw new ZodError([
    { code: 'custom', path: [unused.param], message: unused.message, input: undefined },
  ]);
}
