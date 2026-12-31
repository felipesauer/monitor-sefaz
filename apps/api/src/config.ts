import cron from 'node-cron';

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
   *   IntegraNotas preenche as lacunas). É o padrão. Mesmo motor do collector, para
   *   os números baterem entre os dois.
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
  /** No modo `soap`, confere se quem responde é mesmo a SEFAZ. Padrão: sim. */
  readonly verifySefazTls: boolean;
  /** Mede a NFS-e Nacional (Sefin Nacional e ADN) a cada rodada. Padrão: sim. */
  readonly nfseCheck: boolean;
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

const DEFAULT_CRON = '*/5 * * * *';

type Env = Readonly<Record<string, string | undefined>>;

/** O valor sem os espaços das pontas; vazio conta como ausente (o compose e os painéis passam). */
function readEnv(env: Env, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

/**
 * Um inteiro a partir de `min`. Recusa o resto em vez de adivinhar: o `parseInt` lia "72h"
 * como 72 ms, e o histórico sumia sem nenhum erro.
 */
function intEnv(env: Env, name: string, fallback: number, min: number, max?: number): number {
  const raw = readEnv(env, name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(raw) || value < min || value > (max ?? Number.MAX_SAFE_INTEGER)) {
    const range = max === undefined ? `a partir de ${min}` : `de ${min} a ${max}`;
    const unit = name.endsWith('_MS') ? ', em milissegundos' : '';
    throw new Error(
      `${name} não aceita "${raw}": informe um número inteiro ${range}${unit} (ex.: ${fallback}).`
    );
  }
  return value;
}

/** `true` ou `false`. Recusa o resto, em vez de adivinhar o que um "não" quis dizer. */
function boolEnv(env: Env, name: string, fallback: boolean): boolean {
  const raw = readEnv(env, name)?.toLowerCase();
  if (raw === undefined) return fallback;
  if (raw !== 'true' && raw !== 'false') {
    throw new Error(`${name} não aceita "${raw}": use true ou false.`);
  }
  return raw === 'true';
}

const STATUS_SOURCES = ['hybrid', 'availability', 'soap'] as const;

function statusSourceEnv(env: Env): AppConfig['statusSource'] {
  const raw = readEnv(env, 'STATUS_SOURCE');
  if (raw === undefined) return 'hybrid';
  const source = STATUS_SOURCES.find((s) => s === raw.toLowerCase());
  if (!source) {
    throw new Error(`STATUS_SOURCE não aceita "${raw}": use ${STATUS_SOURCES.join(', ')}.`);
  }
  return source;
}

function cronEnv(env: Env): string {
  const raw = readEnv(env, 'CRON_EXPRESSION');
  if (raw === undefined) return DEFAULT_CRON;
  if (!cron.validate(raw)) {
    throw new Error(
      `CRON_EXPRESSION não aceita "${raw}": informe uma expressão cron (ex.: ${DEFAULT_CRON}, ` +
        'a cada 5 minutos).'
    );
  }
  return raw;
}

/** Lê as variáveis de ambiente. Lança com o nome, o valor e um exemplo se alguma for inválida. */
export function loadConfig(env: Env = process.env): AppConfig {
  return {
    port: intEnv(env, 'PORT', 3333, 1, 65_535),
    host: readEnv(env, 'HOST') ?? '0.0.0.0',
    redisUrl: readEnv(env, 'REDIS_URL') ?? 'redis://localhost:6379',
    cronExpression: cronEnv(env),
    environments: ['production'],
    statusSource: statusSourceEnv(env),
    concurrency: intEnv(env, 'SEFAZ_CONCURRENCY', 5, 1),
    timeoutMs: intEnv(env, 'SEFAZ_TIMEOUT_MS', 15_000, 1_000),
    historyRetentionMs: intEnv(env, 'HISTORY_RETENTION_MS', 72 * 60 * 60 * 1000, 60 * 60 * 1000),
    certPath: env.SEFAZ_CERT_PATH ?? '',
    certPassphrase: env.SEFAZ_CERT_PASSPHRASE ?? '',
    verifySefazTls: boolEnv(env, 'SEFAZ_TLS_VERIFY', true),
    nfseCheck: boolEnv(env, 'NFSE_CHECK', true),
    rateLimitMax: intEnv(env, 'RATE_LIMIT_MAX', 120, 0),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  };
}
