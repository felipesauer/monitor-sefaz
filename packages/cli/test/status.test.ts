import { createServer, type RequestListener } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  ALL_UFS,
  DOC_LABEL,
  DocumentType,
  UF_CONTINGENCY_AUTHORIZERS,
} from '@monitor-sefaz/catalog';
import { afterEach, describe, expect, it } from 'vitest';
import { stateText, svcOf } from '../src/status.js';
import {
  DEFAULT_SITE_URL,
  DOC_LABELS,
  UFS,
  docLabel,
  fetchStatus,
  servicesOf,
} from '../src/index.js';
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

  it('manda a senha do endereço no cabeçalho, e não na URL nem no erro', async () => {
    let asked = '';
    let sent: RequestInit['headers'];
    const fetchImpl = (async (url: URL, init?: RequestInit) => {
      asked = String(url);
      sent = init?.headers;
      return new Response('', { status: 401 });
    }) as unknown as typeof fetch;
    const failed = fetchStatus('https://ana:s%40nha@exemplo.com/m', fetchImpl);
    await expect(failed).rejects.toThrow(/^o site respondeu HTTP 401$/);
    expect(asked).toBe('https://exemplo.com/m/data/status.json');
    expect(sent).toMatchObject({
      authorization: `Basic ${Buffer.from('ana:s@nha').toString('base64')}`,
    });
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

describe('fetchStatus, falhas de rede', () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  async function serve(listener: RequestListener): Promise<string> {
    const server = createServer(listener).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    close = () => {
      server.closeAllConnections();
      server.close();
    };
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it('desiste do servidor que aceita a conexão e não responde', async () => {
    const url = await serve(() => {});
    await expect(fetchStatus(url, fetch, 50)).rejects.toThrow('o site não respondeu em 0,05 s');
  });

  it('desiste também quando o corpo para no meio', async () => {
    const url = await serve((_req, res) => {
      res.setHeader('content-type', 'application/json');
      res.write('{"generatedAt":');
    });
    await expect(fetchStatus(url, fetch, 200)).rejects.toThrow('o site não respondeu em 0,2 s');
  });

  it('diz o código do erro quando não há conexão', async () => {
    const url = await serve(() => {});
    close?.();
    await expect(fetchStatus(url)).rejects.toThrow('sem conexão com 127.0.0.1');
    await expect(fetchStatus(url)).rejects.toThrow('ECONNREFUSED');
  });

  it('uma página HTML no lugar do JSON vira formato inesperado', async () => {
    const url = await serve((_req, res) => res.end('<html>login</html>'));
    await expect(fetchStatus(url)).rejects.toThrow('formato inesperado');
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

describe('SVC da contingência', () => {
  it('é o mesmo do catálogo em todas as UFs e documentos', () => {
    for (const document of Object.values(DocumentType)) {
      for (const uf of ALL_UFS) {
        const code = UF_CONTINGENCY_AUTHORIZERS[document]?.[uf];
        expect(svcOf(document, uf)).toBe(code ? code.replace(/^SVC/, 'SVC-') : null);
      }
    }
  });

  it('só aparece no serviço em contingência que tem um SVC', () => {
    const service = { document: 'NFe', uf: 'SP', cStat: null, xMotivo: null } as const;
    expect(stateText({ ...service, state: 'CONTINGENCY' })).toBe('Contingência (SVC-AN)');
    expect(stateText({ ...service, state: 'DOWN' })).toBe('Indisponível');
    expect(stateText({ ...service, document: 'NFCe', state: 'CONTINGENCY' })).toBe('Contingência');
  });
});

describe('docLabel', () => {
  it('a cópia é igual à tabela do catálogo, na mesma ordem', () => {
    expect(DOC_LABELS).toEqual(Object.values(DOC_LABEL));
    for (const doc of Object.values(DocumentType)) expect(docLabel(doc)).toBe(DOC_LABEL[doc]);
  });
});
