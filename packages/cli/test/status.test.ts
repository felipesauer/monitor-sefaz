import { ALL_UFS } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SITE_URL, UFS, fetchStatus, servicesOf } from '../src/index.js';
import { SNAPSHOT, fakeFetch } from './helpers.js';

describe('fetchStatus', () => {
  it('lê o status.json do site publicado', async () => {
    let asked = '';
    const fetchImpl = (async (url: URL) => {
      asked = String(url);
      return new Response(JSON.stringify(SNAPSHOT));
    }) as unknown as typeof fetch;
    const snap = await fetchStatus(DEFAULT_SITE_URL, fetchImpl);
    expect(asked).toBe('https://felipesauer.github.io/monitor-sefaz/data/status.json');
    expect(snap.services).toHaveLength(4);
  });

  it('aceita endereço sem barra no fim', async () => {
    let asked = '';
    const fetchImpl = (async (url: URL) => {
      asked = String(url);
      return new Response(JSON.stringify(SNAPSHOT));
    }) as unknown as typeof fetch;
    await fetchStatus('https://exemplo.com/monitor', fetchImpl);
    expect(asked).toBe('https://exemplo.com/monitor/data/status.json');
  });

  it('descarta serviços com estado desconhecido', async () => {
    const body = {
      ...SNAPSHOT,
      services: [...SNAPSHOT.services, { document: 'NFe', uf: 'RJ', state: 'NOVO' }],
    };
    const snap = await fetchStatus(DEFAULT_SITE_URL, fakeFetch(body));
    expect(snap.services.some((s) => s.uf === 'RJ')).toBe(false);
  });

  it('falha com mensagem clara em HTTP de erro ou formato inválido', async () => {
    await expect(fetchStatus(DEFAULT_SITE_URL, fakeFetch({}, 503))).rejects.toThrow('HTTP 503');
    await expect(fetchStatus(DEFAULT_SITE_URL, fakeFetch({ foo: 1 }))).rejects.toThrow(
      'formato inesperado'
    );
  });
});

describe('servicesOf', () => {
  it('ordena os documentos como no site', () => {
    expect(servicesOf(SNAPSHOT, 'MT').map((s) => s.document)).toEqual(['NFe', 'NFCe', 'CTe']);
  });
});

describe('UFS', () => {
  it('é a mesma lista do catálogo', () => {
    expect([...UFS].sort()).toEqual([...ALL_UFS].sort());
  });
});
