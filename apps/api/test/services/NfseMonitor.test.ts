import { describe, expect, it, vi } from 'vitest';
import { nfseFileSchema } from '@monitor-sefaz/contracts';
import { recordNfse, parseNfseWindow, type NfseSample } from '@monitor-sefaz/core';
import {
  NFSE_NO_NETWORK_DETAIL,
  NfseMonitor,
  unreadWithoutNetwork,
} from '../../src/services/NfseMonitor.js';
import { BROKEN, FINE, NO_ROUTE, isSefin, measuring, memoryNfseStore } from '../helpers/nfse.js';

const T0 = Date.parse('2026-12-31T12:00:00.000Z');
const at = (i: number): string => new Date(T0 + i * 5 * 60_000).toISOString();

describe('unreadWithoutNetwork', () => {
  const sample = (id: string, noConnection: boolean): NfseSample => ({
    id,
    status: 'offline',
    httpStatus: null,
    handshakeMs: null,
    responseMs: null,
    detail: 'ECONNREFUSED',
    ...(noConnection ? { noConnection: true as const } : {}),
  });

  it('sem conexão com nenhuma API, a rodada inteira fica sem leitura', () => {
    const out = unreadWithoutNetwork([sample('sefin', true), sample('adn', true)]);
    expect(out.map((s) => [s.unread, s.detail])).toEqual([
      [true, NFSE_NO_NETWORK_DETAIL],
      [true, NFSE_NO_NETWORK_DETAIL],
    ]);
  });

  it('uma API sem conexão e outra respondendo: a que falhou segue fora do ar', () => {
    const samples = [sample('sefin', true), sample('adn', false)];
    expect(unreadWithoutNetwork(samples)).toEqual(samples);
    expect(unreadWithoutNetwork([])).toEqual([]);
  });
});

describe('NfseMonitor', () => {
  /** As rodadas, como o Scheduler as faz: mede e grava. */
  async function rounds(monitor: NfseMonitor, count: number, from = 0) {
    const events: string[] = [];
    for (let i = from; i < from + count; i += 1) {
      const round = await monitor.record(await monitor.check(), at(i));
      events.push(...round.events.map((e) => `${i} ${e.type} ${e.serviceId}`));
    }
    return events;
  }

  it('sem internet, sai "sem leitura", e não "fora do ar", sem aviso', async () => {
    const store = memoryNfseStore();
    let answer = FINE;
    const monitor = new NfseMonitor(
      store,
      () => {},
      measuring(() => answer)
    );
    await rounds(monitor, 1);
    answer = NO_ROUTE;
    expect(await rounds(monitor, 4, 1)).toEqual([]);
    const file = nfseFileSchema.parse(store.file);
    expect(file.incidents).toEqual([]);
    for (const service of file.services) {
      // O estado repete a última leitura, e a página mostra "sem leitura".
      expect(service).toMatchObject({
        unread: true,
        status: 'online',
        detail: NFSE_NO_NETWORK_DETAIL,
        uptime24h: 1,
      });
      expect(service.strip).not.toContain('x');
    }
  });

  it('sem nenhuma leitura desde que subiu, o arquivo continua válido', async () => {
    const store = memoryNfseStore();
    const monitor = new NfseMonitor(
      store,
      () => {},
      measuring(() => NO_ROUTE)
    );
    const round = await monitor.record(await monitor.check(), at(0));
    expect(round.line).toBe(
      'NFS-e Nacional: sefin sem leitura · adn sem leitura · sefin-restrita sem leitura · ' +
        'adn-restrita sem leitura'
    );
    const file = nfseFileSchema.parse(store.file);
    expect(file.services[0]).toMatchObject({ unread: true, since: null, uptime24h: null });
  });

  it('avisa a queda na segunda rodada fora e a volta, só das APIs de produção', async () => {
    const store = memoryNfseStore();
    let down = false;
    const monitor = new NfseMonitor(
      store,
      () => {},
      measuring((url) =>
        down && (isSefin(url) || url.includes('producaorestrita')) ? BROKEN : FINE
      )
    );
    await rounds(monitor, 1);
    down = true;
    const fall = await rounds(monitor, 2, 1);
    down = false;
    const back = await rounds(monitor, 1, 3);
    expect([...fall, ...back]).toEqual(['2 NFSE_DOWN NFSe:sefin', '3 NFSE_RECOVERED NFSe:sefin']);
    const file = nfseFileSchema.parse(store.file);
    expect(file.incidents?.map((x) => [x.id, x.start, x.end])).toEqual([['sefin', at(1), at(3)]]);
  });

  it('dá o estado de agora de cada API de produção, para conferir os avisos pendentes', async () => {
    const monitor = new NfseMonitor(
      memoryNfseStore(),
      () => {},
      measuring(() => BROKEN)
    );
    await rounds(monitor, 1);
    const round = await monitor.record(await monitor.check(), at(1));
    expect(round.states).toEqual({ 'NFSe:sefin': 'DOWN', 'NFSe:adn': 'DOWN' });
  });

  it('continua a janela guardada depois de um reinício', async () => {
    const store = memoryNfseStore();
    const before = new NfseMonitor(
      store,
      () => {},
      measuring(() => BROKEN)
    );
    await rounds(before, 1);
    const after = new NfseMonitor(
      store,
      () => {},
      measuring(() => BROKEN)
    );
    // A queda vale na segunda rodada fora, a primeira depois do reinício.
    expect(await rounds(after, 1, 1)).toEqual(['1 NFSE_DOWN NFSe:sefin', '1 NFSE_DOWN NFSe:adn']);
    expect(parseNfseWindow(store.window).rounds.map((r) => r.at)).toEqual([at(0), at(1)]);
  });

  it('com o Redis fora, avisa pela memória, não apaga a janela guardada e junta as duas depois', async () => {
    const store = memoryNfseStore();
    store.window = recordNfse(parseNfseWindow(null), at(0), await measuring(() => FINE)());
    const getNfseWindow = store.getNfseWindow.bind(store);
    let redisUp = false;
    store.getNfseWindow = async () => {
      if (!redisUp) throw new Error('Redis indisponível: sem conexão');
      return getNfseWindow();
    };
    const logError = vi.fn();
    const monitor = new NfseMonitor(
      store,
      logError,
      measuring(() => BROKEN)
    );
    expect(await rounds(monitor, 2, 1)).toEqual(['2 NFSE_DOWN NFSe:sefin', '2 NFSE_DOWN NFSe:adn']);
    expect(store.saves).toBe(0);
    expect(logError).toHaveBeenCalledOnce();
    expect(logError).toHaveBeenCalledWith(
      'NFS-e Nacional só na memória, sem o Redis: Redis indisponível: sem conexão'
    );
    redisUp = true;
    // A queda já avisada não se repete.
    expect(await rounds(monitor, 1, 3)).toEqual([]);
    expect(parseNfseWindow(store.window).rounds.map((r) => r.at)).toEqual([
      at(0),
      at(1),
      at(2),
      at(3),
    ]);
  });
});
