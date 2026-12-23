/**
 * O armazenamento não respondeu, ou recusou o comando. O `statusCode` faz o Fastify
 * responder 503 em vez de 500: a API está de pé, quem falta é o Redis.
 */
export class StoreUnavailableError extends Error {
  public readonly statusCode = 503;

  constructor(reason: string, cause: unknown) {
    super(`Redis indisponível: ${reason}`, { cause });
    this.name = 'StoreUnavailableError';
  }
}
