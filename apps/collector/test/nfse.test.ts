import { nfseFileSchema } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import {
  checkNfse,
  classifyNfse,
  isCertificateAlert,
  NFSE_MTLS_DETAIL,
  describeNfse,
  NFSE_APIS,
  NFSE_SLOW_MS,
  nfseFile,
  parseNfseWindow,
  recordNfse,
  type NfseSample,
} from '../src/nfse.js';

const ok = (id: string, ms = 300): NfseSample => ({
  id,
  status: 'online',
  httpStatus: 200,
  handshakeMs: 120,
  responseMs: ms,
});
const down = (id: string): NfseSample => ({
  id,
  status: 'offline',
  httpStatus: null,
  handshakeMs: null,
  responseMs: null,
  detail: 'ECONNREFUSED',
});

describe('classifyNfse', () => {
  it('resposta abaixo de 500 está no ar, mesmo 401 ou 404', () => {
    for (const code of [200, 302, 401, 404]) {
      expect(
        classifyNfse('sefin', { httpStatus: code, handshakeMs: 80, responseMs: 200 }).status
      ).toBe('online');
    }
  });

  it('lenta acima do limite, fora no 5xx ou sem resposta', () => {
    expect(
      classifyNfse('a', { httpStatus: 200, handshakeMs: 80, responseMs: NFSE_SLOW_MS + 1 })
    ).toMatchObject({ status: 'slow', detail: `resposta em ${NFSE_SLOW_MS + 1} ms` });
    expect(classifyNfse('a', { httpStatus: 503, handshakeMs: 80, responseMs: 100 })).toMatchObject({
      status: 'offline',
      detail: 'o servidor respondeu HTTP 503',
    });
    expect(
      classifyNfse('a', {
        httpStatus: null,
        handshakeMs: null,
        responseMs: null,
        error: 'ETIMEDOUT',
      })
    ).toMatchObject({ status: 'offline', detail: 'ETIMEDOUT' });
  });
});

describe('checkNfse', () => {
  it('mede todas as APIs e não deixa um erro derrubar a rodada', async () => {
    const samples = await checkNfse(NFSE_APIS, async (url) => {
      if (url.includes('adn.nfse')) throw new Error('boom');
      return { httpStatus: 200, handshakeMs: 90, responseMs: 250 };
    });
    expect(samples.map((s) => [s.id, s.status])).toEqual([
      ['sefin', 'online'],
      ['adn', 'offline'],
      ['sefin-restrita', 'online'],
      ['adn-restrita', 'online'],
    ]);
    expect(samples[1]?.detail).toBe('boom');
    expect(describeNfse(samples.slice(0, 2))).toBe(
      'NFS-e Nacional: sefin online HTTP 200 250 ms · adn offline (boom)'
    );
  });

  it('só aponta para endereços oficiais do nfse.gov.br', () => {
    for (const api of NFSE_APIS) expect(new URL(api.url).hostname).toMatch(/\.nfse\.gov\.br$/);
  });
});

describe('API que pede certificado digital', () => {
  it('reconhece o alerta de certificado vindo do servidor', () => {
    const err = (code: string) => Object.assign(new Error('x'), { code });
    expect(isCertificateAlert(err('ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE'))).toBe(true);
    expect(isCertificateAlert(err('ERR_SSL_SSLV3_ALERT_BAD_CERTIFICATE'))).toBe(true);
    expect(isCertificateAlert(err('ERR_SSL_TLSV13_ALERT_CERTIFICATE_REQUIRED'))).toBe(true);
    expect(isCertificateAlert(err('ECONNREFUSED'))).toBe(false);
    expect(isCertificateAlert(new Error('sem código'))).toBe(false);
  });

  it('conta o alerta como no ar, e lento acima do limite', () => {
    const alert = { httpStatus: null, handshakeMs: null, responseMs: 120, tlsAlert: true };
    expect(classifyNfse('adn', alert)).toMatchObject({
      status: 'online',
      detail: NFSE_MTLS_DETAIL,
    });
    expect(classifyNfse('adn', { ...alert, responseMs: NFSE_SLOW_MS + 1 }).status).toBe('slow');
    expect(classifyNfse('adn', { ...alert, tlsAlert: false }).status).toBe('offline');
  });
});

describe('janela e arquivo', () => {
  const apis = NFSE_APIS.slice(0, 2);

  it('ignora janela fora do formato e descarta o que passou de 7 dias', () => {
    expect(parseNfseWindow({ v: 1, rounds: [] })).toEqual({ v: 2, rounds: [] });
    let w = parseNfseWindow(null);
    w = recordNfse(w, '2026-12-01T00:00:00.000Z', [ok('sefin')]);
    w = recordNfse(w, '2026-12-09T00:00:00.000Z', [ok('sefin')]);
    expect(w.rounds.map((r) => r.at)).toEqual(['2026-12-09T00:00:00.000Z']);
    // A mesma rodada não entra duas vezes.
    w = recordNfse(w, '2026-12-09T00:00:00.000Z', [down('sefin')]);
    expect(w.rounds).toHaveLength(1);
    expect(w.rounds[0]?.s.sefin).toBe('x');
  });

  it('resume 24 h, uptime e desde quando', () => {
    let w = parseNfseWindow(null);
    const t0 = Date.parse('2026-12-16T10:00:00.000Z');
    const at = (min: number) => new Date(t0 + min * 60_000).toISOString();
    // 10:00 e 10:05 no ar; 10:20 fora; 10:25 e 10:40 no ar de novo.
    w = recordNfse(w, at(0), [ok('sefin', 200), ok('adn', 400)]);
    w = recordNfse(w, at(5), [ok('sefin', 300), ok('adn', 400)]);
    w = recordNfse(w, at(20), [down('sefin'), ok('adn', 400)]);
    w = recordNfse(w, at(25), [ok('sefin', 250), ok('adn', 400)]);
    const last = [ok('sefin', 260), ok('adn', 400)];
    w = recordNfse(w, at(40), last);
    const file = nfseFile(w, last, at(40), apis);
    expect(() => nfseFileSchema.parse(file)).not.toThrow();
    expect(file.start).toBe('2026-12-15T10:45:00.000Z');
    const sefin = file.services[0]!;
    expect(sefin.strip).toHaveLength(96);
    // Intervalos de 15 min: 10:00 a 10:15 no ar, 10:15 a 10:30 com a queda, 10:30 no ar.
    expect(sefin.strip.slice(-4)).toBe('-oxo');
    expect(sefin.uptime24h).toBe(0.8);
    expect(sefin.since).toBe(at(25));
    expect(sefin.latency.slice(-4)).toEqual([null, 300, 250, 260]);
    expect(file.services[1]?.since).toBe(at(0));
    expect(file.services[1]?.uptime7d).toBe(1);
  });
});
