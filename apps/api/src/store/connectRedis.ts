import { Redis } from 'ioredis';

/**
 * Prazo de cada comando do Redis (ms). Menor que os 5 s do HEALTHCHECK do Dockerfile,
 * para a rota de prontidão responder antes de ele desistir.
 */
export const REDIS_COMMAND_TIMEOUT_MS = 3_000;

/**
 * Conexão dos comandos. Por padrão o ioredis guarda numa fila o que chega com o Redis
 * fora e espera ele voltar: as rotas, a rodada e o encerramento travavam junto. Aqui o
 * comando falha na hora sem conexão, e no prazo quando a conexão existe e não responde.
 */
export function connectRedis(url: string, onError: (message: string) => void): Redis {
  return watchErrors(
    new Redis(url, {
      commandTimeout: REDIS_COMMAND_TIMEOUT_MS,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
    }),
    onError
  );
}

/**
 * Conexão dedicada ao subscribe, que não aceita outros comandos. Aqui a fila é o que
 * se quer: a assinatura espera o Redis voltar.
 */
export function connectSubscriber(url: string, onError: (message: string) => void): Redis {
  return watchErrors(new Redis(url, { maxRetriesPerRequest: null }), onError);
}

/** Avisa uma vez por queda, e não a cada tentativa de reconexão. */
function watchErrors(redis: Redis, onError: (message: string) => void): Redis {
  let down = false;
  redis.on('error', (err: Error) => {
    if (!down) onError(`Redis fora do ar: ${err.message}`);
    down = true;
  });
  redis.on('ready', () => {
    down = false;
  });
  return redis;
}
