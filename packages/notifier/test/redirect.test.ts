import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { postJson } from '../src/channels/Channel.js';
import { describeFailures } from '../src/channels/DeliveryError.js';
import { parseNotifierConfig } from '../src/config.js';
import { Notifier } from '../src/Notifier.js';

const down: NotificationEventDTO = {
  type: 'SERVICE_DOWN',
  serviceId: 'NFe:SP',
  occurredAt: '2026-12-23T12:00:00.000Z',
};

const servers: Server[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.close();
});

/** Sobe um servidor local que anota os pedidos e responde o que `reply` mandar. */
async function listen(reply: () => { status: number; location?: string }) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    req.resume();
    requests.push(`${req.method} ${req.url}`);
    const { status, location } = reply();
    res.writeHead(status, location ? { Location: location } : {}).end('ok');
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests };
}

describe('canal que redireciona', () => {
  it.each([301, 302, 303, 307, 308])(
    'HTTP %i conta como falha, sem seguir nem tentar de novo',
    async (status) => {
      const final = await listen(() => ({ status: 200 }));
      const proxy = await listen(() => ({ status, location: `${final.url}/SEGREDO` }));
      const result = await new Notifier(
        parseNotifierConfig({
          NOTIFY_NTFY_URL: `${proxy.url}/topico`,
          NOTIFY_WEBHOOK_URL: `${proxy.url}/hook`,
        })
      ).notify([down]);

      expect(result).toMatchObject({ sent: 0, failed: 2 });
      expect(proxy.requests.sort()).toEqual(['POST /', 'POST /hook']);
      expect(final.requests).toEqual([]);
      const lines = describeFailures(result);
      expect(lines[0]).toContain(`o endereço redireciona (HTTP ${status}) e o aviso não chega`);
      expect(lines[0]).toContain('configure o endereço final');
      expect(lines.join()).not.toContain('SEGREDO');
    }
  );

  it('o redirecionamento do Google Apps Script é uma entrega; o do login do Google, não', async () => {
    const reply = (status: number, location: string) =>
      postJson(
        'https://script.google.com/macros/s/x/exec',
        {},
        {
          fetchImpl: async () => ({ ok: false, status, headers: new Headers({ location }) }),
        }
      );
    await expect(
      reply(302, 'https://script.googleusercontent.com/macros/echo?user_content_key=x')
    ).resolves.toBeUndefined();
    for (const location of [
      'https://accounts.google.com/ServiceLogin?continue=https://script.googleusercontent.com/',
      'https://script.googleusercontent.com.example.com/',
      'http://script.googleusercontent.com/',
      '/macros/echo',
    ]) {
      await expect(reply(302, location)).rejects.toThrow('o endereço redireciona (HTTP 302)');
    }
    await expect(reply(301, 'https://script.googleusercontent.com/')).rejects.toThrow('HTTP 301');
  });

  it('a resposta opaca do navegador (status 0) também conta', async () => {
    let calls = 0;
    const pending = postJson(
      'https://x',
      {},
      {
        fetchImpl: async () => {
          calls += 1;
          return { ok: false, status: 0, type: 'opaqueredirect' };
        },
      }
    );
    await expect(pending).rejects.toThrow('o endereço redireciona e o aviso não chega');
    expect(calls).toBe(1);
  });
});
