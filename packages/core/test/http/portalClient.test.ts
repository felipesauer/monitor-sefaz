import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { createPortalClient } from '../../src/http/portalClient.js';

/**
 * Um host que nunca abre a conexão: o endereço dele não chega. Sem `proxy: false`, quem
 * tem `HTTPS_PROXY` na máquina testaria a conexão com o proxy.
 */
const unreachable = { lookup: () => {}, proxy: false } as const;

describe('createPortalClient', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
  });

  /** Um servidor local que responde depois de `delayMs`. */
  async function serve(delayMs: number): Promise<string> {
    server = createServer((_req, res) => {
      setTimeout(() => res.end('pronto'), delayMs);
    });
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  }

  it.each(['http', 'https'])('desiste cedo de um host que não abre a conexão (%s)', async (p) => {
    const client = createPortalClient(20_000, undefined, 50);
    const started = Date.now();
    await expect(client.get(`${p}://portal.invalid/`, unreachable)).rejects.toMatchObject({
      code: 'ETIMEDOUT',
      message: 'sem conexão com portal.invalid em 50 ms',
    });
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('espera a resposta de quem conectou e está lento, além do prazo da conexão', async () => {
    const client = createPortalClient(5_000, undefined, 50);
    const response = await client.get<Buffer>(await serve(300));
    expect(Buffer.from(response.data).toString()).toBe('pronto');
  });

  it('o prazo da resposta continua valendo depois de conectar', async () => {
    const client = createPortalClient(100, undefined, 5_000);
    await expect(client.get(await serve(3_000))).rejects.toThrow('timeout of 100ms exceeded');
  });

  it('a conexão reaproveitada não herda o prazo da abertura', async () => {
    const client = createPortalClient(5_000, undefined, 50);
    const url = await serve(120);
    await client.get(url);
    await expect(client.get(url)).resolves.toMatchObject({ status: 200 });
  });
});
