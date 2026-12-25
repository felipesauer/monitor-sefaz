import { createServer, type Server } from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AxiosSoapClient } from '../../src/checker/SoapClient.js';
import { selfSignedCertificate } from '../helpers/selfSignedCertificate.js';

/** Um servidor que não é a SEFAZ, com um certificado feito por ele mesmo. */
describe('AxiosSoapClient com um servidor desconhecido', () => {
  let server: Server;
  let url: string;
  const received = vi.fn();

  beforeEach(async () => {
    received.mockReset();
    // O servidor é local: um proxy da máquina não pode entrar no caminho.
    vi.stubEnv('NO_PROXY', '127.0.0.1');
    vi.stubEnv('no_proxy', '127.0.0.1');
    server = createServer(selfSignedCertificate(), (_req, res) => {
      received();
      res.end('<cStat>107</cStat>');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `https://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    server.closeAllConnections();
    server.close();
  });

  it('por padrão recusa, e nada chega a ele', async () => {
    await expect(new AxiosSoapClient().post(url, 'x', { timeoutMs: 2000 })).rejects.toMatchObject({
      code: 'DEPTH_ZERO_SELF_SIGNED_CERT',
    });
    expect(received).not.toHaveBeenCalled();
  });

  it('com rejectUnauthorized: false, aceita', async () => {
    const client = new AxiosSoapClient({ rejectUnauthorized: false });
    const response = await client.post(url, 'x', { timeoutMs: 2000 });
    expect(response.body).toBe('<cStat>107</cStat>');
  });
});
