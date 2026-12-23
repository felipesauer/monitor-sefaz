import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** Fixas no compose, montadas à mão (certificado) ou sem uso na API. */
const NOT_FORWARDED = ['PORT', 'HOST', 'REDIS_URL', 'SEFAZ_CERT_PATH', 'SEFAZ_CERT_PASSPHRASE'];

describe('docker-compose.yml', () => {
  const compose = read('../../../docker-compose.yml');

  it('repassa ao contêiner as variáveis do .env que a API lê', () => {
    const config = read('../src/config.ts');
    const names = [...config.matchAll(/(?:process\.env\.|intEnv\(')([A-Z_]+)/g)].map((m) => m[1]!);
    const forwarded = [...new Set(names)].filter((name) => !NOT_FORWARDED.includes(name));

    expect(forwarded).toContain('STATUS_SOURCE');
    for (const name of forwarded) {
      expect(compose).toContain(`${name}: \${${name}:-`);
    }
  });

  it('repassa a hora do resumo diário', () => {
    expect(compose).toContain('NOTIFY_DIGEST_HOUR: ${NOTIFY_DIGEST_HOUR:-}');
  });

  it('publica o Redis, que não tem senha, só na própria máquina', () => {
    expect(compose).toMatch(/- '127\.0\.0\.1:\$\{REDIS_PORT:-6379\}:6379'/);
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
