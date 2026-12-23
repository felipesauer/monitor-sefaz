import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpPageFetcher } from '../../src/http/pageFetcher.js';

let server: Server | undefined;

async function serve(listener: RequestListener): Promise<string> {
  server = createServer(listener);
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

describe('createHttpPageFetcher', () => {
  it('segue o redirecionamento, decodifica pelo charset e se identifica', async () => {
    let agent: string | undefined;
    const url = await serve((req, res) => {
      if (req.url === '/') return res.writeHead(302, { Location: '/tabela' }).end();
      agent = req.headers['user-agent'];
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end('Alíquota');
    });
    const get = createHttpPageFetcher({ deadlineMs: 5_000, maxBytes: 1_000, userAgent: 'teste' });
    expect(await get(url)).toBe('Alíquota');
    expect(agent).toBe('teste');
  });

  it('desiste de um corpo maior que o teto', async () => {
    const url = await serve((_req, res) => res.end('x'.repeat(2_000)));
    const get = createHttpPageFetcher({ deadlineMs: 5_000, maxBytes: 1_000 });
    await expect(get(url)).rejects.toThrow(/maxContentLength/);
  });

  it('lança quando a resposta não é 200', async () => {
    const url = await serve((_req, res) => res.writeHead(503).end('manutenção'));
    const get = createHttpPageFetcher({ deadlineMs: 5_000, maxBytes: 1_000 });
    await expect(get(url)).rejects.toThrow('HTTP 503');
  });

  it('o prazo vale para a resposta inteira, mesmo com o corpo pingando', async () => {
    const url = await serve((_req, res) => {
      res.writeHead(200);
      const drip = setInterval(() => res.write('.'), 20);
      res.on('close', () => clearInterval(drip));
    });
    const get = createHttpPageFetcher({ deadlineMs: 200, maxBytes: 1_000_000 });
    await expect(get(url)).rejects.toThrow('sem a resposta inteira em 200 ms');
  });
});
