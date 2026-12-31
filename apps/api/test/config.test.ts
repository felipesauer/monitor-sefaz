import { describe, expect, it } from 'vitest';
import { loadConfig, parseTrustProxy } from '../src/config.js';

describe('parseTrustProxy', () => {
  it('desligado por padrão, e com "false" ou 0', () => {
    for (const raw of [undefined, '', ' ', 'false', '0']) expect(parseTrustProxy(raw)).toBe(false);
  });

  it('aceita os endereços dos proxies', () => {
    expect(parseTrustProxy('uniquelocal')).toBe('uniquelocal');
    expect(parseTrustProxy('10.0.0.0/8, 172.18.0.2')).toBe('10.0.0.0/8, 172.18.0.2');
  });

  it('recusa "true" e a quantidade de proxies, que não conferem quem está conectado', () => {
    for (const raw of ['true', '1']) {
      expect(() => parseTrustProxy(raw)).toThrow(`TRUST_PROXY não aceita "${raw}"`);
    }
  });
});

describe('loadConfig', () => {
  it('sem as variáveis, ou com elas vazias, usa os padrões', () => {
    const defaults = {
      port: 3333,
      host: '0.0.0.0',
      redisUrl: 'redis://localhost:6379',
      cronExpression: '*/5 * * * *',
      statusSource: 'hybrid',
      concurrency: 5,
      timeoutMs: 15_000,
      historyRetentionMs: 72 * 60 * 60_000,
      rateLimitMax: 120,
      trustProxy: false,
      verifySefazTls: true,
      nfseCheck: true,
    };
    expect(loadConfig({})).toMatchObject(defaults);
    const names = [
      'PORT',
      'HOST',
      'REDIS_URL',
      'CRON_EXPRESSION',
      'STATUS_SOURCE',
      'SEFAZ_CONCURRENCY',
      'SEFAZ_TIMEOUT_MS',
      'HISTORY_RETENTION_MS',
      'RATE_LIMIT_MAX',
      'TRUST_PROXY',
      'SEFAZ_TLS_VERIFY',
      'NFSE_CHECK',
    ];
    expect(loadConfig(Object.fromEntries(names.map((n) => [n, ' '])))).toMatchObject(defaults);
  });

  it('só desliga a conferência do certificado da SEFAZ com "false"', () => {
    expect(loadConfig({ SEFAZ_TLS_VERIFY: 'False' }).verifySefazTls).toBe(false);
    expect(loadConfig({ SEFAZ_TLS_VERIFY: 'true' }).verifySefazTls).toBe(true);
    expect(() => loadConfig({ SEFAZ_TLS_VERIFY: 'não' })).toThrow(
      'SEFAZ_TLS_VERIFY não aceita "não": use true ou false.'
    );
  });

  it('só desliga a medição da NFS-e Nacional com "false"', () => {
    expect(loadConfig({ NFSE_CHECK: 'false' }).nfseCheck).toBe(false);
    expect(loadConfig({ NFSE_CHECK: 'TRUE' }).nfseCheck).toBe(true);
    expect(() => loadConfig({ NFSE_CHECK: 'off' })).toThrow(
      'NFSE_CHECK não aceita "off": use true ou false.'
    );
  });

  it('lê os valores válidos, e a fonte em maiúsculas', () => {
    expect(
      loadConfig({
        PORT: '8080',
        CRON_EXPRESSION: '*/10 * * * *',
        STATUS_SOURCE: 'SOAP',
        SEFAZ_CONCURRENCY: '2',
        SEFAZ_TIMEOUT_MS: ' 20000 ',
        HISTORY_RETENTION_MS: '604800000',
        RATE_LIMIT_MAX: '0',
      })
    ).toMatchObject({
      port: 8080,
      cronExpression: '*/10 * * * *',
      statusSource: 'soap',
      concurrency: 2,
      timeoutMs: 20_000,
      historyRetentionMs: 604_800_000,
      rateLimitMax: 0,
    });
  });

  it.each([
    ['SEFAZ_CONCURRENCY', '0', 'um número inteiro a partir de 1 (ex.: 5)'],
    ['HISTORY_RETENTION_MS', '72h', 'a partir de 3600000, em milissegundos (ex.: 259200000)'],
    ['HISTORY_RETENTION_MS', '72', 'a partir de 3600000, em milissegundos (ex.: 259200000)'],
    ['SEFAZ_TIMEOUT_MS', '15s', 'a partir de 1000, em milissegundos (ex.: 15000)'],
    ['STATUS_SOURCE', 'oficial', 'use hybrid, availability, soap'],
    ['CRON_EXPRESSION', '5 minutos', 'uma expressão cron (ex.: */5 * * * *'],
    ['RATE_LIMIT_MAX', '-1', 'a partir de 0 (ex.: 120)'],
    ['PORT', '70000', 'de 1 a 65535 (ex.: 3333)'],
  ])('recusa %s=%s, com o nome, o valor e um exemplo', (name, value, hint) => {
    const load = () => loadConfig({ [name]: value });
    expect(load).toThrow(`${name} não aceita "${value}": `);
    expect(load).toThrow(hint);
  });
});
