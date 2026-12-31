import { describe, expect, it } from 'vitest';
import {
  NFSE_APIS,
  checkNfse,
  nfseFile,
  nfseHostKey,
  parseNfseWindow,
  recordNfse,
  type NfseProbeResult,
} from '../../src/index.js';

const T0 = Date.parse('2026-12-16T10:00:00.000Z');
const at = (min: number): string => new Date(T0 + min * 60_000).toISOString();
const answered = (responseMs: number): NfseProbeResult => ({
  httpStatus: 200,
  handshakeMs: 80,
  responseMs,
});

describe('NFS-e Nacional no core', () => {
  it('dá o servidor de cada API com a porta, a chave da sonda de confirmação', () => {
    expect(NFSE_APIS.map((a) => nfseHostKey(a.url))).toEqual([
      'sefin.nfse.gov.br:443',
      'adn.nfse.gov.br:443',
      'sefin.producaorestrita.nfse.gov.br:443',
      'adn.producaorestrita.nfse.gov.br:443',
    ]);
    expect(nfseHostKey('https://127.0.0.1:8443/docs')).toBe('127.0.0.1:8443');
  });

  it('mede com a sonda recebida e resume a latência pela mediana do intervalo', async () => {
    let window = parseNfseWindow(null);
    let samples = await checkNfse(NFSE_APIS, async () => answered(200));
    window = recordNfse(window, at(0), samples);
    samples = await checkNfse(NFSE_APIS, async () => answered(301));
    window = recordNfse(window, at(5), samples);
    const file = nfseFile(window, samples, at(5));
    expect(file.services.map((s) => s.status)).toEqual(['online', 'online', 'online', 'online']);
    // 200 e 301 no mesmo intervalo de 15 min: a mediana arredonda 250,5 para 251.
    expect(file.services[0]?.latency.filter((ms) => ms !== null)).toEqual([251]);
    expect(file.incidents).toEqual([]);
  });
});
