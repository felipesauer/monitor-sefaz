/** Configuração da API, derivada de variáveis de ambiente com defaults seguros. */
export interface AppConfig {
  readonly port: number;
  readonly host: string;
  readonly redisUrl: string;
  /** Expressão cron das checagens agendadas. */
  readonly cronExpression: string;
  /** Ambientes a monitorar (por padrão apenas produção). */
  readonly environments: ('production' | 'homologation')[];
  /**
   * Fonte de status:
   * - `hybrid`: consenso multi-fonte com precedência oficial (`ConsensusCollector`:
   *   SVRS, página da Receita, SEFA-PR e SEFAZ-MS decidem o estado, o
   *   IntegraNotas preenche as lacunas). É o padrão. Mesmo motor do collector e do worker, para os números
   *   baterem entre as três pontas.
   * - `availability`: só o scraping da página oficial (pública, sem cert).
   * - `soap`: consulta SOAP direta (exige rede/cert A1).
   */
  readonly statusSource: 'hybrid' | 'availability' | 'soap';
  /** Concorrência de requisições à SEFAZ por lote. */
  readonly concurrency: number;
  /** Timeout por requisição SEFAZ (ms). */
  readonly timeoutMs: number;
  /** Retenção do histórico curto (ms). Padrão 72h. */
  readonly historyRetentionMs: number;
  /** Caminho do certificado A1 (.pfx) para mTLS. Vazio = sem certificado. */
  readonly certPath: string;
  /** Senha do certificado A1. */
  readonly certPassphrase: string;
  /** Limite de requisições por janela (rate limit). */
  readonly rateLimitMax: number;
  /**
   * Proxies reversos em que a API confia para ler o IP do visitante: os IPs e CIDRs
   * deles, separados por vírgula. `false` = nenhum.
   */
  readonly trustProxy: string | false;
}

/**
 * Lê `TRUST_PROXY`. Recusa `true` e um número de proxies: nenhum dos dois confere quem
 * está do outro lado da conexão, e bastaria inventar um `X-Forwarded-For` por pedido
 * para escapar do limite. O Fastify ignora o número calado, então o erro sai aqui.
 */
export function parseTrustProxy(raw: string | undefined): string | false {
  const value = (raw ?? '').trim();
  if (value === '' || value === 'false' || value === '0') return false;
  if (value === 'true' || /^\d+$/.test(value)) {
    throw new Error(
      `TRUST_PROXY não aceita "${value}": informe o IP ou o CIDR do proxy (ex.: 172.18.0.0/16), ` +
        'ou "uniquelocal" para as redes privadas.'
    );
  }
  return value;
}

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(): AppConfig {
  return {
    port: intEnv('PORT', 3333),
    host: process.env.HOST ?? '0.0.0.0',
    redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
    cronExpression: process.env.CRON_EXPRESSION ?? '*/5 * * * *',
    environments: ['production'],
    statusSource:
      process.env.STATUS_SOURCE === 'soap'
        ? 'soap'
        : process.env.STATUS_SOURCE === 'availability'
          ? 'availability'
          : 'hybrid',
    concurrency: intEnv('SEFAZ_CONCURRENCY', 5),
    timeoutMs: intEnv('SEFAZ_TIMEOUT_MS', 15_000),
    historyRetentionMs: intEnv('HISTORY_RETENTION_MS', 72 * 60 * 60 * 1000),
    certPath: process.env.SEFAZ_CERT_PATH ?? '',
    certPassphrase: process.env.SEFAZ_CERT_PASSPHRASE ?? '',
    rateLimitMax: intEnv('RATE_LIMIT_MAX', 120),
    trustProxy: parseTrustProxy(process.env.TRUST_PROXY),
  };
}
