import { mkdtempSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { DocumentType, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import { Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';
import { addPending, loadNotifierState, notifyWithPending } from '../src/notifierState.js';

const START = Date.parse('2026-12-23T12:00:00.000Z');
type State = NonNullable<NotificationEventDTO['currentState']>;

const down: NotificationEventDTO = {
  type: 'SERVICE_DOWN',
  serviceId: 'NFe:SP',
  uf: 'SP',
  document: DocumentType.NFe,
  previousState: 'OPERATIONAL',
  currentState: 'DOWN',
  cStat: 109,
  source: 'svrs',
  occurredAt: new Date(START).toISOString(),
  payload: { authorizer: 'SP' },
};
const nfseDown: NotificationEventDTO = {
  type: 'NFSE_DOWN',
  serviceId: 'NFSe:sefin',
  occurredAt: down.occurredAt,
  payload: { name: 'Sefin Nacional' },
};

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

/** Dois canais num servidor local (`/discord` e `/hook`) e a pasta de dados de uma coleta. */
async function setup() {
  const status: Record<string, number> = { '/discord-SEGREDO': 204, '/hook-SEGREDO': 200 };
  const delivered: string[] = [];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += String(chunk)));
    req.on('end', () => {
      const code = status[req.url!]!;
      if (code < 300) delivered.push(`${req.url!.slice(1).replace('-SEGREDO', '')} ${body}`);
      res.writeHead(code).end();
    });
  });
  await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const path = join(mkdtempSync(join(tmpdir(), 'notifier-')), 'notifier-state.json');
  const log: string[] = [];
  /** Uma execução do Actions: processo novo, só o arquivo de estado passa de uma para a outra. */
  const round = (minutes: number, events: NotificationEventDTO[], states: Record<string, State>) =>
    notifyWithPending(
      new Notifier(
        parseNotifierConfig(
          {
            NOTIFY_DISCORD_WEBHOOK_URL: `${base}/discord-SEGREDO`,
            NOTIFY_WEBHOOK_URL: `${base}/hook-SEGREDO`,
          },
          { sleep: async () => {} }
        )
      ),
      path,
      events,
      ({ serviceId = '' }) => states[serviceId],
      START + minutes * 60_000,
      (line) => log.push(line)
    );
  return { status, delivered, path, log, round };
}

describe('aviso não entregue, entre execuções do Actions', () => {
  it('é tentado de novo na execução seguinte, só no canal que falhou', async () => {
    const t = await setup();
    const states: Record<string, State> = { 'NFe:SP': 'DOWN', 'NFSe:sefin': 'DOWN' };
    t.status['/discord-SEGREDO'] = 503;
    const first = await t.round(0, [down, nfseDown], states);
    expect(first.result).toMatchObject({ sent: 2, failed: 2 });
    expect(t.delivered.map((d) => d.split(' ')[0])).toEqual(['hook', 'hook']);

    const file = readFileSync(t.path, 'utf8');
    expect(JSON.parse(file).pending).toEqual([
      { event: down, channels: ['discord'] },
      { event: nfseDown, channels: ['discord'] },
    ]);
    // O arquivo é publicado no Pages: nem a URL nem o segredo dela podem estar nele.
    expect(file).not.toMatch(/SEGREDO|127\.0\.0\.1|https?:/);

    t.status['/discord-SEGREDO'] = 204;
    t.delivered.length = 0;
    const second = await t.round(5, [], states);
    expect(second).toMatchObject({ result: { sent: 2, failed: 0 }, retried: 2 });
    expect(t.delivered).toHaveLength(2);
    expect(t.delivered.every((d) => d.startsWith('discord '))).toBe(true);
    expect(t.delivered.join()).toContain('NF-e fora do ar em SP');
    expect(JSON.parse(readFileSync(t.path, 'utf8'))).toEqual({ lastDigestDate: null });

    t.delivered.length = 0;
    await t.round(10, [], states);
    expect(t.delivered).toEqual([]);
  });

  it('o serviço que voltou e o aviso de mais de 1 h são descartados, com log', async () => {
    const t = await setup();
    t.status['/discord-SEGREDO'] = 503;
    await t.round(0, [down, nfseDown], {});
    t.status['/discord-SEGREDO'] = 204;
    t.delivered.length = 0;
    await t.round(5, [], { 'NFe:SP': 'OPERATIONAL' });
    expect(t.delivered).toHaveLength(1);
    expect(t.delivered[0]).toContain('Sefin Nacional');
    expect(t.log).toEqual([
      'discord: aviso não entregue descartado, o serviço já mudou de estado (1)',
    ]);

    addPending(t.path, [{ event: down, channels: ['discord'] }]);
    t.delivered.length = 0;
    await t.round(61, [], { 'NFe:SP': 'DOWN' });
    expect(t.delivered).toEqual([]);
    expect(t.log[1]).toContain('tem mais de 1 h');
    expect(loadNotifierState(t.path).pending).toBeUndefined();
  });

  it('sem nada pendente, não cria o arquivo', async () => {
    const t = await setup();
    await t.round(0, [down], {});
    expect(existsSync(t.path)).toBe(false);
  });
});

describe('notifier-state.json', () => {
  it('o passo das notícias soma o que não entregou sem mexer no resto do estado', async () => {
    const { path } = await setup();
    const state = {
      lastDigestDate: '2026-12-23',
      sourceDegradedAlertedAt: { svrs: down.occurredAt },
      pending: [{ event: down, channels: ['slack'] }],
    };
    writeFileSync(path, JSON.stringify(state));
    const publication = {
      event: { type: 'OFFICIAL_PUBLICATION' as const, occurredAt: down.occurredAt },
      channels: ['ntfy'],
    };
    addPending(path, []);
    addPending(path, [publication]);
    expect(loadNotifierState(path)).toEqual({ ...state, pending: [...state.pending, publication] });
  });

  it('descarta o pendente fora do formato e mantém os outros', async () => {
    const { path } = await setup();
    const good = { event: down, channels: ['slack'] };
    writeFileSync(
      path,
      JSON.stringify({
        lastDigestDate: null,
        pending: [good, { event: { type: 'X' }, channels: ['slack'] }, { event: down }, null],
      })
    );
    expect(loadNotifierState(path).pending).toEqual([good]);
  });
});
