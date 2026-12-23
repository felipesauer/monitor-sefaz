import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../../../.github/scripts/restore-published-data.sh', import.meta.url)
);
const REQUIRED = ['history.json', 'technical-notes.json', 'monthly-reports.json'];

type Reply = { status: number; body?: string };

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** Sobe um "Pages" local e roda o script contra ele. */
async function restore(reply: (path: string, hit: number) => Reply) {
  const hits = new Map<string, number>();
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname.replace(/^\/repo\//, '');
    const hit = (hits.get(path) ?? 0) + 1;
    hits.set(path, hit);
    const { status, body = '' } = reply(path, hit);
    res.writeHead(status).end(body);
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  const dir = mkdtempSync(join(tmpdir(), 'restore-'));
  const child = spawn('bash', [SCRIPT, dir, `http://127.0.0.1:${port}/repo/`], {
    env: { ...process.env, NO_PROXY: '*', no_proxy: '*', RESTORE_RETRY_SECONDS: '0' },
  });
  let output = '';
  child.stdout.on('data', (d) => (output += String(d)));
  child.stderr.on('data', (d) => (output += String(d)));
  const code = await new Promise<number | null>((done) => child.on('close', done));
  return { code, output, dir, hits };
}

const ok: Reply = { status: 200, body: '{"v":1}' };
const missing: Reply = { status: 404, body: '<html>404</html>' };

// Cada caso abre um processo por arquivo: folga para uma máquina ocupada.
describe('restore-published-data.sh', { timeout: 30_000 }, () => {
  it('restaura o que está publicado e segue sem o que dá 404', async () => {
    const { code, dir } = await restore((path) =>
      REQUIRED.some((f) => path === `data/${f}`) || path === 'data/news-retry.json' ? ok : missing
    );

    expect(code).toBe(0);
    expect(readdirSync(dir).sort()).toEqual([...REQUIRED, 'news-retry.json'].sort());
    expect(readFileSync(join(dir, 'history.json'), 'utf8')).toBe('{"v":1}');
  });

  it('um 503 passageiro é tentado de novo', async () => {
    const { code, dir } = await restore((path, hit) =>
      path === 'data/incidents.json' && hit < 3 ? { status: 503 } : ok
    );

    expect(code).toBe(0);
    expect(existsSync(join(dir, 'incidents.json'))).toBe(true);
  });

  it('um 503 que continua falha a rodada, mesmo num arquivo opcional', async () => {
    const { code, output, hits } = await restore((path) =>
      path === 'data/uptime-daily.json' ? { status: 503 } : ok
    );

    expect(code).toBe(1);
    expect(output).toContain('uptime-daily.json: 503 depois de 4 tentativas');
    expect(hits.get('data/uptime-daily.json')).toBe(4);
  });

  it('conteúdo que não é JSON falha a rodada', async () => {
    const { code } = await restore((path) =>
      path === 'data/incidents.json' ? { status: 200, body: '<html>' } : ok
    );

    expect(code).toBe(1);
  });

  it('num site publicado, o 404 de um obrigatório falha', async () => {
    const only = await restore((path) => (path === 'data/monthly-reports.json' ? missing : ok));
    expect(only.code).toBe(1);
    expect(only.output).toContain('sem monthly-reports.json');
    server?.close();

    // A página inicial responde: há um site, só os dados sumiram.
    const site = await restore((path) => (path === '' ? { status: 200, body: '<html>' } : missing));
    expect(site.code).toBe(1);
  });

  it('num fork sem site publicado (404 em tudo), a coleta começa do zero', async () => {
    const { code, output, dir } = await restore(() => missing);

    expect(code).toBe(0);
    expect(output).toContain('primeira coleta');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('cobre todos os arquivos de estado que a coleta lê de volta', () => {
    const src = fileURLToPath(new URL('../src/', import.meta.url));
    const listed = readFileSync(SCRIPT, 'utf8');
    const names = ['collect.ts', 'collect-news.ts'].flatMap((file) =>
      [
        ...readFileSync(join(src, file), 'utf8').matchAll(
          /join\((?:outDir|dataDir), '([^']+\.json)'\)/g
        ),
      ].map((m) => m[1]!)
    );

    expect(names.length).toBeGreaterThan(10);
    expect(names.filter((name) => !listed.includes(name))).toEqual([]);
  });
});
