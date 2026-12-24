import { createServer, type RequestListener, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { DocumentType, Environment } from '@monitor-sefaz/catalog';
import { HttpAvailabilityProvider } from '../../src/availability/AvailabilityProvider.js';
import { AxiosSoapClient } from '../../src/checker/SoapClient.js';
import { createHttpIntegraNotasFetcher } from '../../src/integranotas/httpFetcher.js';
import { CheckerFactory } from '../../src/registry/CheckerFactory.js';
import { createHttpSefaPrFetcher } from '../../src/sefapr/httpFetcher.js';
import { createHttpSefazMsFetcher } from '../../src/sefazms/httpFetcher.js';
import { createHttpSvrsFetcher } from '../../src/svrs/httpFetcher.js';
import {
  createHttpPdfFetcher,
  createHttpTechnicalNotesFetcher,
} from '../../src/technical-notes/httpFetcher.js';

const TIMEOUT_MS = 100;
/** Bem abaixo do `timeout`: cada byte o recomeça. */
const DRIP_MS = 20;

let server: Server | undefined;
let requests = 0;

async function serve(listener: RequestListener): Promise<string> {
  requests = 0;
  server = createServer((req, res) => {
    requests += 1;
    listener(req, res);
  });
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
}

/** Pinga um byte por vez e, sem `bytes`, nunca termina. */
const drip =
  (bytes = Infinity): RequestListener =>
  (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    let sent = 0;
    const timer = setInterval(() => {
      res.write('.');
      sent += 1;
      if (sent >= bytes) res.end();
    }, DRIP_MS);
    res.on('close', () => clearInterval(timer));
  };

afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
});

const noWait = async () => {};

const reads: [string, (url: string) => Promise<unknown>, number][] = [
  ['SOAP', (url) => new AxiosSoapClient().post(url, 'x', { timeoutMs: TIMEOUT_MS }), 1],
  ['SVRS', createHttpSvrsFetcher(TIMEOUT_MS), 1],
  ['SEFA-PR', createHttpSefaPrFetcher(TIMEOUT_MS), 1],
  ['SEFAZ-MS, com a nova tentativa', createHttpSefazMsFetcher(TIMEOUT_MS), 2],
  ['IntegraNotas', createHttpIntegraNotasFetcher(TIMEOUT_MS), 1],
  [
    'página da Receita, com as três tentativas',
    (url) => new HttpAvailabilityProvider(TIMEOUT_MS, noWait).fetchPage(url, DocumentType.NFe),
    3,
  ],
  ['Notas Técnicas', createHttpTechnicalNotesFetcher(TIMEOUT_MS), 1],
  ['PDF', createHttpPdfFetcher(TIMEOUT_MS), 1],
];

describe('tamanho da resposta', () => {
  it('desiste de um corpo maior que 10 MB, também sem Content-Length', async () => {
    const url = await serve((_req, res) => {
      const chunk = Buffer.alloc(1024 * 1024, 'a');
      for (let i = 0; i < 11; i++) res.write(chunk);
      res.end();
    });
    await expect(createHttpSvrsFetcher(5_000)(url)).rejects.toThrow('maxContentLength');
  });
});

describe('prazo da resposta inteira', { timeout: 2_000 }, () => {
  it.each(reads)('não espera para sempre quem pinga bytes: %s', async (_name, read, attempts) => {
    const url = await serve(drip());
    await expect(read(url)).rejects.toMatchObject({
      code: 'ECONNABORTED',
      message: 'timeout of 100ms exceeded',
    });
    expect(requests).toBe(attempts);
  });

  it('o StatusChecker mostra o mesmo texto do timeout', async () => {
    const url = await serve(drip());
    const checker = CheckerFactory.create({
      client: new AxiosSoapClient(),
      options: { timeoutMs: TIMEOUT_MS },
    });
    const result = await checker.check({
      document: DocumentType.NFe,
      uf: 'SP',
      cUF: 35,
      authorizer: 'SP',
      environment: Environment.Production,
      url,
    });
    expect(result.error).toBe('Timeout após 0.1s');
  });

  it('não corta quem é lento mas termina, mesmo além do timeout', async () => {
    const url = await serve(drip(10));
    // 10 bytes a cada 20 ms: 200 ms, contra 150 ms de silêncio e 300 ms no total.
    await expect(createHttpSvrsFetcher(150)(url)).resolves.toBe('.'.repeat(10));
  });

  it('quem não manda nada ainda cai no timeout, sem esperar o prazo inteiro', async () => {
    const url = await serve(() => {});
    const started = Date.now();
    await expect(createHttpSvrsFetcher(500)(url)).rejects.toMatchObject({ code: 'ECONNABORTED' });
    expect(Date.now() - started).toBeLessThan(900);
  });
});
