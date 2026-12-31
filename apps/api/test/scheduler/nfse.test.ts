import { describe, expect, it } from 'vitest';
import type { EnvironmentValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';
import { Scheduler } from '../../src/scheduler/Scheduler.js';
import { NfseMonitor } from '../../src/services/NfseMonitor.js';
import type { StatusStore } from '../../src/store/StatusStore.js';
import type { StatusSource } from '../../src/sources/StatusSource.js';
import { BROKEN, FINE, NO_ROUTE, isSefin, measuring, memoryNfseStore } from '../helpers/nfse.js';
import type { NfseProbeResult } from '@monitor-sefaz/core';

const sefazStore = {
  saveSnapshot: async () => undefined,
  getSnapshot: async () => [],
  getHistory: async () => [],
  removeStale: async () => [],
  publishUpdates: async () => undefined,
} as unknown as StatusStore;

/**
 * A SEFAZ no ar a cada rodada, ou sem nenhuma leitura com `read` falso. A leitura leva
 * `collectMs` no relógio do teste.
 */
function sefaz(t: { read: boolean; at: number; collectMs: number }): StatusSource {
  return {
    name: 'fake',
    expectedServices: () => 1,
    collect: async () => {
      t.at += t.collectMs;
      return [
        {
          id: 'NFe:SP',
          document: 'NFe' as ServiceStatusDTO['document'],
          uf: 'SP',
          authorizer: 'SP',
          environment: 'production',
          state: t.read ? 'OPERATIONAL' : 'ERROR',
          cStat: t.read ? 107 : null,
          xMotivo: null,
          latencyMs: 10,
          error: t.read ? null : 'sem rede',
          checkedAt: '2026-12-31T12:00:00.000Z',
        },
      ];
    },
  };
}

/**
 * Um self-host com a medição da NFS-e e dois canais: o Discord falha enquanto `discordUp`
 * for falso, e o webhook sempre recebe. `probe` é o que a Sefin Nacional responde; as
 * outras APIs respondem no ar.
 */
function setup(notifyEnv: Record<string, string> = {}) {
  const t = {
    at: Date.parse('2026-12-31T12:00:00.000Z'),
    read: true,
    collectMs: 0,
    discordUp: true,
    probe: FINE as NfseProbeResult,
    offline: false,
    delivered: [] as string[],
    lines: [] as string[],
  };
  const notifier = new Notifier(
    parseNotifierConfig(
      {
        NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord.example/h',
        NOTIFY_WEBHOOK_URL: 'https://meu.example/hook',
        ...notifyEnv,
      },
      {
        sleep: async () => {},
        fetchImpl: async (url, init) => {
          if (url.includes('discord') && !t.discordUp) return { ok: false, status: 503 };
          const body = JSON.parse(init.body);
          t.delivered.push(
            body.embeds?.[0]?.title
              ? `discord ${body.embeds[0].title}`
              : `${body.type} ${body.serviceId}`
          );
          return { ok: true, status: 200 };
        },
      }
    )
  );
  const nfseStore = memoryNfseStore();
  const log = (line: string) => void t.lines.push(line);
  const scheduler = new Scheduler(
    sefaz(t),
    sefazStore,
    { cronExpression: '* * * * *', environments: ['production'] as EnvironmentValue[] },
    { info: log, error: log },
    notifier,
    () => t.at,
    undefined,
    undefined,
    new NfseMonitor(
      nfseStore,
      log,
      measuring((url) => (t.offline ? NO_ROUTE : isSefin(url) ? t.probe : FINE))
    )
  );
  const round = async () => {
    t.at += 5 * 60_000;
    await scheduler.runAll();
  };
  return { t, round, nfseStore };
}

describe('Scheduler com a NFS-e Nacional', () => {
  it('mede a cada rodada, grava o nfse.json e põe a medição no log', async () => {
    const { t, round, nfseStore } = setup();
    await round();
    expect(nfseStore.file?.services).toHaveLength(4);
    expect(t.lines).toContain(
      'NFS-e Nacional: sefin online HTTP 200 250 ms · adn online HTTP 200 250 ms · ' +
        'sefin-restrita online HTTP 200 250 ms · adn-restrita online HTTP 200 250 ms'
    );
  });

  it('grava a hora da medição, e não a do fim da rodada da SEFAZ', async () => {
    const { t, round, nfseStore } = setup();
    t.collectMs = 3 * 60_000;
    await round();
    expect(nfseStore.file?.measuredAt).toBe('2026-12-31T12:05:00.000Z');
  });

  it('avisa NFSE_DOWN e NFSE_RECOVERED nos canais configurados, uma vez cada', async () => {
    const { t, round } = setup();
    await round();
    t.probe = BROKEN;
    await round();
    expect(t.delivered).toEqual([]);
    await round();
    await round();
    t.probe = FINE;
    await round();
    await round();
    expect(t.delivered.sort()).toEqual([
      'NFSE_DOWN NFSe:sefin',
      'NFSE_RECOVERED NFSe:sefin',
      'discord 🔴 NFS-e Nacional fora do ar',
      'discord 🟢 NFS-e Nacional normalizada',
    ]);
    expect(t.lines).toContain('Notificações da NFS-e Nacional: 1 eventos, 2 ok, 0 falha');
  });

  it('sem internet, nem a SEFAZ nem a NFS-e avisam nada, e a NFS-e fica sem leitura', async () => {
    const { t, round, nfseStore } = setup();
    await round();
    t.read = false;
    t.offline = true;
    for (let i = 0; i < 4; i += 1) await round();
    expect(t.delivered).toEqual([]);
    expect(nfseStore.file?.services.every((s) => s.unread)).toBe(true);
    expect(nfseStore.file?.incidents).toEqual([]);
  });

  it('o aviso que um canal não recebeu sai na rodada seguinte, só nele', async () => {
    const { t, round } = setup();
    await round();
    t.probe = BROKEN;
    t.discordUp = false;
    await round();
    await round();
    expect(t.delivered).toEqual(['NFSE_DOWN NFSe:sefin']);
    expect(t.lines.join('\n')).toContain('Notificações da NFS-e Nacional: discord: HTTP 503');
    t.discordUp = true;
    await round();
    expect(t.delivered).toEqual(['NFSE_DOWN NFSe:sefin', 'discord 🔴 NFS-e Nacional fora do ar']);
    await round();
    expect(t.delivered).toHaveLength(2);
  });

  it('o aviso pendente cai quando a API já voltou', async () => {
    const { t, round } = setup();
    await round();
    t.probe = BROKEN;
    t.discordUp = false;
    await round();
    await round();
    t.probe = FINE;
    await round();
    t.discordUp = true;
    await round();
    expect(t.delivered).not.toContain('discord 🔴 NFS-e Nacional fora do ar');
    expect(t.lines.join('\n')).toContain('o serviço já mudou de estado');
  });

  it('respeita o NOTIFY_EVENTS', async () => {
    const { t, round } = setup({ NOTIFY_EVENTS: 'SERVICE_DOWN' });
    await round();
    t.probe = BROKEN;
    await round();
    await round();
    expect(t.delivered).toEqual([]);
  });
});
