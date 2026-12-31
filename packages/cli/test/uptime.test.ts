import { ALL_UFS } from '@monitor-sefaz/catalog';
import { describe, expect, it, vi } from 'vitest';
// O CLI não depende do contracts nem do site: os testes leem o código deles pelo caminho, para
// conferir que a conta copiada dá o mesmo número que o relatório do site e o /api/v1/uptime.
import {
  lastDaysPeriod as apiLastDaysPeriod,
  monthPeriod as apiMonthPeriod,
  uptimePeriod as apiUptimePeriod,
} from '../../contracts/src/uptime-period.js';
import { UPTIME_DAILY_RETENTION_DAYS } from '../../contracts/src/uptime-daily.js';
import { monthlyUptime, uptimeDay as apiUptimeDay } from '../../contracts/src/uptime-day.js';
import { formatUptime as siteFormatUptime } from '../../../apps/web/src/lib/monthlyReport.js';
import { DOC_ORDER, EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, UFS, run } from '../src/index.js';
import {
  CATALOG_UFS,
  UPTIME_MAX_DAYS,
  lastDaysPeriod,
  monthPeriod,
  percentText,
  uptimeDay,
  uptimePeriod,
} from '../src/uptime.js';
import type { UptimeCounter, UptimeDaily, UptimeView } from '../src/uptime.js';
import { fakeFetch, makeIO, NOW } from './helpers.js';

const DAY_MS = 86_400_000;
const UPDATED = '2026-12-15T16:00:00.000Z';

/** Os dias de `from` a `to`, inclusive. */
function dayRange(from: string, to: string): string[] {
  const days: string[] = [];
  for (let t = Date.parse(`${from}T12:00:00Z`); t <= Date.parse(`${to}T12:00:00Z`); t += DAY_MS) {
    days.push(new Date(t).toISOString().slice(0, 10));
  }
  return days;
}

/** Todos os serviços com fonte: o NF3e de MT não tem. */
const IDS = DOC_ORDER.flatMap((document) => UFS.map((uf) => `${document}:${uf}`)).filter(
  (id) => id !== 'NF3e:MT'
);

/**
 * Medida de 10/11 a 15/12/2026 (hoje, no relógio dos testes), 288 leituras por dia. A NF-e de
 * SP fica 12 leituras fora em 20/11, e o CT-e de MT não tem leitura de 01/12 a 10/12.
 */
function file(updatedAt = UPDATED, from = '2026-11-10'): UptimeDaily {
  const days: UptimeDaily['days'] = {};
  for (const day of dayRange(from, '2026-12-15')) {
    const counters: Record<string, UptimeCounter> = {};
    for (const id of IDS) {
      if (id === 'CTe:MT' && day >= '2026-12-01' && day <= '2026-12-10') continue;
      counters[id] = id === 'NFe:SP' && day === '2026-11-20' ? [276, 288] : [288, 288];
    }
    days[day] = counters;
  }
  return { updatedAt, days };
}

const DAILY = { v: 1 as const, ...file() };

function readView(out: string[]): UptimeView {
  expect(out).toHaveLength(1);
  return JSON.parse(out.join('')) as UptimeView;
}

/** Gerador de números fixo: os mesmos dados "ao acaso" em toda rodada. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

/** Um arquivo com buracos, dias vazios, contadores zerados e um serviço que o CLI não conhece. */
function randomFile(): UptimeDaily {
  const random = seeded(659);
  const days: UptimeDaily['days'] = {};
  for (const day of dayRange('2026-06-20', '2027-01-05')) {
    const roll = random();
    if (roll < 0.05) continue;
    if (roll < 0.08) {
      days[day] = {};
      continue;
    }
    const counters: Record<string, UptimeCounter> = { 'NFX:SP': [5, 9] };
    for (const id of IDS) {
      const r = random();
      if (r < 0.1) continue;
      const total = r < 0.15 ? 0 : 200 + Math.floor(random() * 100);
      counters[id] = [total - Math.floor(random() * random() * 30 * Number(total > 0)), total];
    }
    days[day] = counters;
  }
  return { updatedAt: '2027-01-05T14:00:00.000Z', days };
}

describe('uptime: a mesma conta do contracts', () => {
  const daily = randomFile();
  const periods = [
    ...['2026-06', '2026-07', '2026-12', '2027-01', '2027-02', '2026-05'].map((month) =>
      monthPeriod(month, '2027-01-05')
    ),
    ...[1, 7, 30, 90, 200].map((days) => lastDaysPeriod(days, '2027-01-05')),
  ];
  const filters: { name: string; matches?: (id: string) => boolean }[] = [
    { name: 'tudo' },
    { name: 'uma UF', matches: (id) => id.endsWith(':SP') },
    { name: 'um documento em duas UFs', matches: (id) => id === 'CTe:MT' || id === 'CTe:RS' },
    { name: 'o serviço sem fonte', matches: (id) => id === 'NF3e:MT' },
  ];

  it.each(periods)('dá o mesmo resultado que o uptimePeriod de %j', (period) => {
    for (const { matches } of filters) {
      expect(uptimePeriod(daily, period, matches)).toEqual(
        apiUptimePeriod({ v: 1, ...daily }, period, matches)
      );
    }
  });

  it('dá o mesmo número que o relatório mensal do site', () => {
    for (const month of ['2026-07', '2026-12']) {
      const period = uptimePeriod(daily, monthPeriod(month, '2027-01-05'))!;
      expect(period.services.length).toBeGreaterThan(200);
      for (const s of period.services) {
        const site = monthlyUptime({ v: 1, ...daily }, s.id).find((m) => m.month === month)!;
        expect({ up: s.up, total: s.total, days: s.days }).toEqual({
          up: site.up,
          total: site.total,
          days: site.days,
        });
        expect(percentText(s.percent)).toBe(siteFormatUptime((site.up / site.total) * 100));
      }
    }
  });

  it('corta as casas como o site: uma leitura fora em 30 mil não vira 100%', () => {
    expect(percentText(Math.floor((29_999 * 10_000) / 30_000) / 100)).toBe('99,99%');
    expect(siteFormatUptime((29_999 / 30_000) * 100)).toBe('99,99%');
    expect(percentText(100)).toBe('100,00%');
  });

  it('os períodos e o dia de Brasília são os do contracts', () => {
    for (const today of ['2026-12-31', '2027-01-01', '2028-02-29', '2026-03-15']) {
      for (const month of ['2024-02', '2026-12', '2027-01', '2028-02', '2026-03']) {
        expect(monthPeriod(month, today)).toEqual(apiMonthPeriod(month, today));
      }
      for (const days of [1, 2, 31, 60, 200]) {
        expect(lastDaysPeriod(days, today)).toEqual(apiLastDaysPeriod(days, today));
      }
    }
    for (const at of [
      '2026-12-31T02:59:59.999Z',
      '2026-12-31T03:00:00.000Z',
      '2027-01-01T02:30:00.000Z',
      '2026-07-01T12:00:00.000Z',
    ]) {
      expect(uptimeDay(at)).toBe(apiUptimeDay(at));
    }
    expect(UPTIME_MAX_DAYS).toBe(UPTIME_DAILY_RETENTION_DAYS);
    expect(CATALOG_UFS).toEqual(ALL_UFS);
  });
});

describe('uptime: o comando', () => {
  it('lê o uptime-daily.json e dá a disponibilidade de um mês fechado', async () => {
    const fetchImpl = vi.fn(fakeFetch(DAILY));
    const { io, out, err } = makeIO(fetchImpl);
    const code = await run(['uptime', 'SP', '--doc', 'nfe', '--month', '2026-12'], io);
    expect(err).toEqual([]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://felipesauer.github.io/monitor-sefaz/data/uptime-daily.json'
    );
    const text = out.join('\n');
    expect(text).toContain('Disponibilidade da SEFAZ (SP; NF-e)');
    expect(text).toContain('Período: dezembro de 2026, até hoje (de 01/12/2026 a 15/12/2026).');
    expect(text).toContain('NF-e em SP  100,00%  (4.320 de 4.320 leituras no ar)');
    expect(text).not.toContain('Atenção');
    expect(code).toBe(EXIT_OK);
  });

  it('sem --month nem --days, é o mês em andamento, como na API', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'SP', '--doc', 'nfe', '--json'], io)).toBe(EXIT_OK);
    expect(readView(out)).toMatchObject({
      month: '2026-12',
      days: null,
      from: '2026-12-01',
      to: '2026-12-15',
      complete: true,
    });
  });

  it('mês medido em parte diz desde que dia há medida, e não passa por inteiro', async () => {
    const { io, out, err } = makeIO(fakeFetch(DAILY));
    const code = await run(['uptime', 'SP', '--doc', 'nfe', '--month', '2026-11'], io);
    expect(code).toBe(EXIT_PROBLEM);
    expect(err).toEqual([]);
    const text = out.join('\n');
    expect(text).toContain('Período: novembro de 2026 (de 01/11/2026 a 30/11/2026).');
    expect(text).toContain(
      'Atenção: período medido em parte: há medida em 21 dos 30 dias, desde 10/11/2026. ' +
        'O número vale para os dias medidos, e não para o período inteiro.'
    );
    expect(text).toContain('NF-e em SP   99,80%  (6.036 de 6.048 leituras no ar)');
  });

  it('no JSON, os serviços são os da API e o trecho medido vem à parte', async () => {
    const { io, out, err } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'São Paulo', '--doc=nfe', '--month=2026-11', '--json'], io)).toBe(
      EXIT_PROBLEM
    );
    expect(err.join('')).toContain('desde 10/11/2026');
    const view = readView(out);
    const api = apiUptimePeriod(DAILY, apiMonthPeriod('2026-11', '2026-12-15'), (id) => {
      return id === 'NFe:SP';
    })!;
    expect(view).toMatchObject({
      from: api.from,
      to: api.to,
      complete: false,
      since: api.since,
      updatedAt: api.updatedAt,
      services: api.services,
      periodDays: 30,
      measuredDays: 21,
      measuredFrom: '2026-11-10',
      measuredTo: '2026-11-30',
      ufs: ['SP'],
      documents: ['NFe'],
      incomplete: true,
    });
    expect(view.services).toEqual([
      { id: 'NFe:SP', document: 'NFe', uf: 'SP', up: 6036, total: 6048, percent: 99.8, days: 21 },
    ]);
  });

  it('mês sem medida é dito, e não vira 0%', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'SP', '--month', '2026-10'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain(
      'Atenção: sem medida de 01/10/2026 a 31/10/2026; não dá para dizer a disponibilidade desse ' +
        'período. O site guarda medidas de 10/11/2026 a 15/12/2026.'
    );
    expect(text).not.toContain('%');
    expect(text).not.toContain('Sem leitura');

    const json = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'SP', '--month', '2027-01', '--json'], json.io)).toBe(EXIT_PROBLEM);
    expect(readView(json.out)).toMatchObject({
      complete: false,
      measuredDays: 0,
      measuredFrom: null,
      services: [],
      unread: [],
      incomplete: true,
    });
  });

  it('com --days, conta os últimos dias até hoje', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'MT', '--days', '30', '--json'], io)).toBe(EXIT_OK);
    const view = readView(out);
    expect(view).toMatchObject({
      month: null,
      days: 30,
      from: '2026-11-16',
      to: '2026-12-15',
      complete: true,
      measuredDays: 30,
    });
    // Todos os documentos de MT menos a NF3e, que não tem fonte e não muda o código de saída.
    expect(view.services.map((s) => s.document)).toEqual(DOC_ORDER.filter((d) => d !== 'NF3e'));
    expect(view.unread).toEqual([{ document: 'NF3e', ufs: ['MT'] }]);
    expect(view.services.find((s) => s.id === 'CTe:MT')).toMatchObject({ days: 20 });
  });

  it('diz em quantos dias o serviço teve leitura e o que ficou sem leitura', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'MT', '--doc', 'cte,nf3e', '--days', '30'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('Período: últimos 30 dias, contando hoje (de 16/11/2026 a 15/12/2026).');
    expect(text).toContain(
      'CT-e em MT  100,00%  (5.760 de 5.760 leituras no ar; em 20 dos 30 dias)'
    );
    expect(text).toContain('Sem leitura no período: NF3e em MT.');
  });

  it('junta os documentos que faltam nas mesmas UFs', async () => {
    const only = { v: 1, updatedAt: UPDATED, days: { '2026-12-15': { 'NFe:SP': [288, 288] } } };
    const { io, out } = makeIO(fakeFetch(only));
    expect(await run(['uptime', 'SP', 'MT', '--doc', 'nfe,cte,nf3e', '--days', '1'], io)).toBe(
      EXIT_PROBLEM
    );
    expect(out.join('\n')).toContain('Sem leitura no período: NF-e em MT; CT-e, NF3e em SP, MT.');
  });

  it('o serviço pedido pelo nome sem leitura nenhuma não vira 0%', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['uptime', 'MT', '--doc', 'nf3e', '--days', '1'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('Período: hoje (15/12/2026).');
    expect(text).toContain('Sem leitura no período: NF3e em MT.');
    expect(text).not.toContain('%');
  });

  it('coleta parada avisa quando o período chega até ela, e não num mês fechado', async () => {
    const old = { v: 1, ...file('2026-12-15T10:00:00.000Z', '2026-11-01') };
    const running = makeIO(fakeFetch(old));
    expect(await run(['uptime', 'SP', '--doc', 'nfe'], running.io)).toBe(EXIT_PROBLEM);
    expect(running.out.join('\n')).toContain('a coleta pode estar parada');

    // Em 04/01/2027, novembro está fechado: a coleta parada não muda o número dele.
    const closed = makeIO(fakeFetch(old));
    closed.io.now = () => NOW + 20 * DAY_MS;
    expect(await run(['uptime', 'SP', '--doc', 'nfe', '--month', '2026-11'], closed.io)).toBe(
      EXIT_OK
    );
    expect(closed.out.join('\n')).not.toContain('Atenção');

    // Dezembro ficou sem medida depois do dia 15: o aviso diz até quando há.
    const december = makeIO(fakeFetch(old));
    december.io.now = () => NOW + 20 * DAY_MS;
    expect(await run(['uptime', 'SP', '--doc', 'nfe', '--month', '2026-12'], december.io)).toBe(
      EXIT_PROBLEM
    );
    expect(december.out.join('\n')).toContain(
      'há medida em 15 dos 31 dias, desde 01/12/2026 até 15/12/2026.'
    );
  });

  it('respeita a URL alternativa', async () => {
    const fetchImpl = vi.fn(fakeFetch(DAILY));
    const { io } = makeIO(fetchImpl);
    await run(['uptime', 'SP', '--url', 'https://example.test/meu-monitor'], io);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://example.test/meu-monitor/data/uptime-daily.json'
    );
  });

  it.each([
    [['--month', '2026-13']],
    [['--month', '2026-1']],
    [['--month', 'dezembro']],
    [['--month', '2026-11', '--month', '2026-12']],
    [['--month', '2026-12', '--days', '30']],
    [['--days', '0']],
    [['--days', String(UPTIME_MAX_DAYS + 1)]],
    [['--doc', 'nfse']],
    [['--doc', 'invalido']],
    [['--accept-contingency']],
    [['--interval', '60']],
    [['XX']],
  ])('recusa opções inválidas (%j) antes de ler', async (args) => {
    const fetchImpl = vi.fn(fakeFetch(DAILY));
    const { io, out, err } = makeIO(fetchImpl);
    expect(await run(['uptime', ...args], io)).toBe(EXIT_ERROR);
    expect(out).toEqual([]);
    expect(err.length).toBeGreaterThan(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('explica o que vale em cada caso', async () => {
    const cases: [string[], string][] = [
      [['uptime', '--month', '2026-12', '--days', '3'], 'Use --month ou --days, não os dois.'],
      [['incidents', '--month', '2026-12'], '--month vale só em uptime.'],
      [['status', '--days', '3'], '--days vale só em incidents, agenda e uptime.'],
      [['uptime', '--doc', 'nfse'], 'NFS-e Nacional não está no uptime'],
      [['uptime', '--month', '2026-13'], '--month inválido: 2026-13. Use o formato AAAA-MM'],
      [['uptime', '--days', '201'], '--days precisa de um número inteiro de 1 a 200'],
    ];
    for (const [argv, message] of cases) {
      const { io, err } = makeIO(fakeFetch(DAILY));
      expect(await run(argv, io)).toBe(EXIT_ERROR);
      expect(err.join('')).toContain(message);
    }
  });

  it('a ajuda mostra o comando', async () => {
    const { io, out } = makeIO(fakeFetch(DAILY));
    expect(await run(['--help'], io)).toBe(EXIT_OK);
    expect(out.join('')).toContain('monitor-sefaz uptime [UF...]');
    expect(out.join('')).toContain('--month <AAAA-MM>');
  });

  it('HTTP 404 ou corpo que não é JSON não vira período sem medida', async () => {
    for (const fetchImpl of [
      fakeFetch({}, 404),
      (async () => new Response('<html>Login</html>')) as typeof fetch,
    ]) {
      const { io, out, err } = makeIO(fetchImpl);
      expect(await run(['uptime', '--json'], io)).toBe(EXIT_ERROR);
      expect(out).toEqual([]);
      expect(err.join('')).toContain('Não foi possível ler a disponibilidade');
    }
  });

  it.each([
    null,
    { ...DAILY, v: 2 },
    { ...DAILY, updatedAt: 'ontem' },
    { ...DAILY, days: [] },
    { ...DAILY, days: { '2026-12-32': {} } },
    { ...DAILY, days: { '2026-12-15': [] } },
    { ...DAILY, days: { '2026-12-15': { 'NFe:SP': [289, 288] } } },
    { ...DAILY, days: { '2026-12-15': { 'NFe:SP': [-1, 288] } } },
    { ...DAILY, days: { '2026-12-15': { 'NFe:SP': [1.5, 288] } } },
    { ...DAILY, days: { '2026-12-15': { 'NFe:SP': [288] } } },
  ])('arquivo inválido (%j) é erro, e não uma porcentagem', async (fixture) => {
    const { io, out, err } = makeIO(fakeFetch(fixture));
    expect(await run(['uptime'], io)).toBe(EXIT_ERROR);
    expect(out).toEqual([]);
    expect(err.join('')).toContain('uptime-daily.json veio num formato inesperado');
  });
});
