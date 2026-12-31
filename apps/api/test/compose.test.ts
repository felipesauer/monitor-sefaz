import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Fixas no compose, montadas à mão (certificado) ou sem uso na API. */
const NOT_FORWARDED = ['PORT', 'HOST', 'REDIS_URL', 'SEFAZ_CERT_PATH', 'SEFAZ_CERT_PASSPHRASE'];

describe('docker-compose.yml', () => {
  const compose = read('../../../docker-compose.yml');

  it('repassa ao contêiner as variáveis do .env que a API lê', () => {
    const config = read('../src/config.ts');
    const names = [...config.matchAll(/(?:\benv\.|\w+Env\(env, ')([A-Z_]+)/g)].map((m) => m[1]!);
    const forwarded = [...new Set(names)].filter((name) => !NOT_FORWARDED.includes(name));

    expect(forwarded.sort()).toEqual([
      'CRON_EXPRESSION',
      'HISTORY_RETENTION_MS',
      'NFSE_CHECK',
      'RATE_LIMIT_MAX',
      'SEFAZ_CONCURRENCY',
      'SEFAZ_TIMEOUT_MS',
      'SEFAZ_TLS_VERIFY',
      'STATUS_SOURCE',
      'TRUST_PROXY',
    ]);
    for (const name of forwarded) {
      expect(compose).toContain(`${name}: \${${name}:-`);
    }
  });

  it('repassa toda variável de aviso, que também está no .env.example e na coleta do Actions', () => {
    const config = read('../../../packages/notifier/src/config.ts');
    const names = [...new Set([...config.matchAll(/env\.(NOTIFY_[A-Z_]+)/g)].map((m) => m[1]!))];
    const example = read('../../../.env.example');
    const collect = read('../../../.github/workflows/collect.yml');

    expect(names).toEqual(expect.arrayContaining(['NOTIFY_DIGEST_HOUR', 'NOTIFY_UFS']));
    for (const name of names) {
      expect(compose).toContain(`${name}: \${${name}:-}`);
      expect(example).toContain(`# ${name}=`);
      expect(collect).toMatch(new RegExp(`${name}: \\$\\{\\{ (secrets|vars)\\.${name} \\}\\}`));
    }
  });

  it('publica o Redis, que não tem senha, só na própria máquina', () => {
    expect(compose).toMatch(/- '127\.0\.0\.1:\$\{REDIS_PORT:-6379\}:6379'/);
  });

  it('a API roda sem gravar no disco da imagem e sem permissões de sobra', () => {
    const app = compose.slice(compose.indexOf('\n  app:'));
    expect(app).toMatch(/^ {4}read_only: true$/m);
    expect(app).toMatch(/^ {4}tmpfs: \['\/tmp'\]$/m);
    expect(app).toMatch(/^ {4}cap_drop: \['ALL'\]$/m);
    expect(app).toMatch(/^ {4}security_opt: \['no-new-privileges:true'\]$/m);
  });

  it('sobe todos os serviços de novo quando o servidor reinicia', () => {
    const services = compose.match(/^ {4}container_name:/gm) ?? [];
    const restarts = compose.match(/^ {4}restart: unless-stopped$/gm) ?? [];

    expect(services.length).toBeGreaterThan(0);
    expect(restarts).toHaveLength(services.length);
  });
});

describe('Dockerfile', () => {
  it('o HEALTHCHECK usa a rota que confere o Redis', () => {
    expect(read('../../../Dockerfile')).toMatch(/HEALTHCHECK[^#]*\/api\/v1\/ready"/);
  });

  it('os dados congelados do repositório ficam fora da imagem', () => {
    expect(read('../../../.dockerignore').split('\n')).toContain('apps/web/public/data');
  });
});
