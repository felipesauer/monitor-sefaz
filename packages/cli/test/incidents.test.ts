import { describe, expect, it, vi } from 'vitest';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, parseArgs, run } from '../src/index.js';
import type { IncidentsView } from '../src/incidents.js';
import { fakeFetch, makeIO, NOW } from './helpers.js';

const START = '2026-12-14T14:30:00.000Z';
const END = '2026-12-14T15:40:00.000Z';
const UPDATED = '2026-12-15T16:00:00.000Z';
const OPEN_START = '2026-12-15T15:30:00.000Z';
const CUTOFF = '2026-12-08T16:02:00.000Z';
const DAY_MS = 86_400_000;
const minute = 60_000;

const DOWN = {
  id: 'NFe:MT',
  authorizer: 'SVRS',
  state: 'DOWN',
  start: START,
  end: END,
};
const OPEN = {
  id: 'CTe:SP',
  authorizer: 'SVRS',
  state: 'SLOWDOWN',
  start: OPEN_START,
  end: null,
};
const OVERLAP = {
  ...DOWN,
  id: 'NFe:SP',
  start: '2026-12-07T15:00:00.000Z',
  end: CUTOFF,
};
const BEFORE = { ...OVERLAP, end: '2026-12-08T16:01:59.999Z' };
const ARCHIVE = {
  v: 1,
  since: '2026-09-16T16:00:00.000Z',
  updatedAt: UPDATED,
  runs: [DOWN, OPEN, OVERLAP, BEFORE, { ...DOWN, id: 'MDFe:MT' }, { ...DOWN, id: 'NFe:MG' }],
};

function readView(out: string[]): IncidentsView {
  expect(out).toHaveLength(1);
  return JSON.parse(out.join('')) as IncidentsView;
}

describe('incidents: período, documentos e UFs', () => {
  it('usa incidents.json e ordena por início, mantendo os horários de cada UF', async () => {
    const fetchImpl = vi.fn(fakeFetch(ARCHIVE));
    const { io, out, err } = makeIO(fetchImpl);
    const code = await run(['incidents', 'MT', 'São Paulo', '--doc', 'NF-e,CTe'], io);
    expect(code).toBe(EXIT_PROBLEM);
    expect(err).toEqual([]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toBe(
      'https://felipesauer.github.io/monitor-sefaz/data/incidents.json'
    );
    const text = out.join('\n');
    expect(text).toContain('últimos 7 dias');
    expect(text).toContain('Horários de Brasília.');
    expect(text).toContain(
      'CT-e em SP · Instável · início: 15/12/2026, 12:30; em andamento na última leitura, 15/12/2026, 13:00 (30 min até ali)'
    );
    expect(text).toContain(
      'NF-e em MT · Indisponível · início: 14/12/2026, 11:30; fim: 14/12/2026, 12:40 (1 h 10 min)'
    );
    expect(text).toContain('NF-e em SP · Indisponível · início: 07/12/2026, 12:00');
    expect(text).not.toContain('MDF-e em MT');
    expect(text).not.toContain('NF-e em MG');
    expect(text.indexOf('CT-e em SP')).toBeLessThan(text.indexOf('NF-e em MT'));
    expect(text.indexOf('NF-e em MT')).toBeLessThan(text.indexOf('NF-e em SP'));
    expect(text.match(/NF-e em SP/g)).toHaveLength(1);
  });

  it('com --json, mantém uma linha por serviço, o fim e a duração medida', async () => {
    const { io, out, err } = makeIO(fakeFetch(ARCHIVE));
    io.color = true;
    expect(
      await run(['incidents', 'MT,SP', 'MT', '--doc=nfe,cte,nfe', '--days=7', '--json'], io)
    ).toBe(EXIT_PROBLEM);
    expect(err).toEqual([]);
    const view = readView(out);
    expect(view).toMatchObject({
      days: 7,
      stale: false,
      incomplete: false,
      ufs: ['MT', 'SP'],
      documents: ['NFe', 'CTe'],
      since: ARCHIVE.since,
      updatedAt: UPDATED,
      requestedFrom: CUTOFF,
      coveredFrom: CUTOFF,
      lateReadings: [],
      warnings: [],
      incidents: [
        {
          document: 'CTe',
          uf: 'SP',
          state: 'SLOWDOWN',
          authorizer: 'SVRS',
          start: OPEN_START,
          end: null,
          status: 'ongoing',
          open: true,
          observedUntil: UPDATED,
          durationMs: 30 * minute,
        },
        {
          document: 'NFe',
          uf: 'MT',
          state: 'DOWN',
          authorizer: 'SVRS',
          start: START,
          end: END,
          status: 'closed',
          open: false,
          observedUntil: END,
          durationMs: 70 * minute,
        },
        {
          document: 'NFe',
          uf: 'SP',
          start: OVERLAP.start,
          end: CUTOFF,
          status: 'closed',
          open: false,
        },
      ],
    });
    expect(view.incidents).toHaveLength(3);
  });

  it('compara instantes e não a grafia ISO (ou o fuso do terminal)', async () => {
    const offset = {
      ...OPEN,
      start: '2026-12-15T15:00:00+02:00',
    };
    const utc = { ...OPEN, id: 'CTe:MT', start: '2026-12-15T14:00:00.000Z' };
    const { io, out } = makeIO(fakeFetch({ ...ARCHIVE, runs: [offset, utc] }));
    expect(await run(['incidents', '--json'], io)).toBe(EXIT_PROBLEM);
    const view = readView(out);
    expect(view.incidents.map((r) => r.uf)).toEqual(['MT', 'SP']);
  });

  it('aceita 1 e 90 dias, e não corta a duração de queda que atravessa o começo do período', async () => {
    const recent = { ...DOWN, start: '2026-12-13T00:00:00Z', end: '2026-12-15T15:50:00Z' };
    const { io, out } = makeIO(fakeFetch({ ...ARCHIVE, runs: [recent, OVERLAP] }));
    expect(await run(['incidents', '--days', '1', '--json'], io)).toBe(EXIT_OK);
    const view = readView(out);
    expect(view.incidents).toHaveLength(1);
    expect(view.incidents[0]?.durationMs).toBe(Date.parse(recent.end) - Date.parse(recent.start));
    expect(view.requestedFrom).toBe(new Date(NOW - DAY_MS).toISOString());

    const longest = makeIO(fakeFetch({ ...ARCHIVE, runs: [recent, OVERLAP] }));
    expect(await run(['incidents', '--days=90', '--json'], longest.io)).toBe(EXIT_OK);
    expect(readView(longest.out).incidents).toHaveLength(2);
  });

  it('sem filtro, lista todas; filtro sem ocorrências diz só o que está registrado', async () => {
    const all = makeIO(fakeFetch(ARCHIVE));
    expect(await run(['incidents', '--json'], all.io)).toBe(EXIT_PROBLEM);
    expect(readView(all.out).incidents).toHaveLength(5);
    const empty = makeIO(fakeFetch(ARCHIVE));
    expect(await run(['incidents', 'AC', '--doc', 'nfe'], empty.io)).toBe(EXIT_OK);
    expect(empty.out.join('')).toContain('Nenhuma queda ou instabilidade registrada no período.');
  });

  it('sem data de fim usa a última leitura, mesmo com várias horas de duração', async () => {
    const { io, out } = makeIO(fakeFetch({ ...ARCHIVE, runs: [{ ...OPEN, start: START }] }));
    expect(await run(['incidents'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('')).toContain('1 dia e 1 h até ali');
  });
});

describe('incidents: leitura velha, período incompleto e fim desconhecido', () => {
  it('arquivo velho sem ocorrência não afirma que não houve queda, JSON traz aviso', async () => {
    const stale = { ...ARCHIVE, updatedAt: '2026-12-14T16:00:00Z', runs: [] };
    const plain = makeIO(fakeFetch(stale));
    expect(await run(['incidents'], plain.io)).toBe(EXIT_PROBLEM);
    expect(plain.out.join('')).toContain('a coleta pode estar parada');
    expect(plain.out.join('')).toContain('Nada registrado no trecho coberto');
    expect(plain.out.join('')).not.toContain('Nenhuma queda ou instabilidade');

    const json = makeIO(fakeFetch(stale));
    expect(await run(['incidents', '--json'], json.io)).toBe(EXIT_PROBLEM);
    const view = readView(json.out);
    expect(view).toMatchObject({ stale: true, incomplete: true, incidents: [] });
    expect(view.warnings).toEqual(json.err);
    expect(json.err.join('')).toContain('a coleta pode estar parada');
  });

  it('arquivo anterior a todo o período pedido não diz que estava tudo normal', async () => {
    const old = { ...ARCHIVE, updatedAt: '2026-12-10T00:00:00Z', runs: [] };
    const { io, out } = makeIO(fakeFetch(old));
    expect(await run(['incidents', '--days', '1'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('')).toContain('arquivo não tem leitura nesse período');
    expect(out.join('')).not.toContain('Nenhuma queda ou instabilidade');
  });

  it('os 20 minutos são o mesmo limite de leitura velha de status', async () => {
    for (const [age, expected] of [
      [20 * minute, EXIT_OK],
      [20 * minute + 1, EXIT_PROBLEM],
    ]) {
      const fixture = { ...ARCHIVE, runs: [], updatedAt: new Date(NOW - age!).toISOString() };
      const { io, out } = makeIO(fakeFetch(fixture));
      expect(await run(['incidents', '--json'], io)).toBe(expected);
      expect(readView(out).stale).toBe(expected === EXIT_PROBLEM);
    }
  });

  it('com arquivo velho, uma queda aberta não significa que ainda está acontecendo', async () => {
    const updatedAt = '2026-12-15T15:55:00Z';
    const fixture = { ...ARCHIVE, runs: [{ ...OPEN, start: START }], updatedAt };
    const plain = makeIO(fakeFetch(fixture));
    plain.io.now = () => NOW + DAY_MS;
    expect(await run(['incidents'], plain.io)).toBe(EXIT_PROBLEM);
    expect(plain.out.join('')).toContain('sem fim registrado até a última leitura');
    expect(plain.out.join('')).not.toContain('em andamento');

    const json = makeIO(fakeFetch(fixture));
    json.io.now = plain.io.now;
    expect(await run(['incidents', '--json'], json.io)).toBe(EXIT_PROBLEM);
    expect(readView(json.out).incidents[0]).toMatchObject({
      status: 'unconfirmed',
      end: null,
      observedUntil: updatedAt,
      durationMs: Date.parse(updatedAt) - Date.parse(START),
    });
  });

  it('queda sem leitura, aberta ou encerrada pelo prazo, não inventa volta nem duração', async () => {
    const lastReadAt = '2026-12-14T15:00:00.000Z';
    const fixture = {
      ...ARCHIVE,
      runs: [
        { ...DOWN, end: lastReadAt, lastReadAt },
        { ...DOWN, id: 'CTe:SP', end: null, lastReadAt },
      ],
    };
    const plain = makeIO(fakeFetch(fixture));
    expect(await run(['incidents'], plain.io)).toBe(EXIT_PROBLEM);
    expect(plain.out.join('')).toContain(
      'sem leitura desde 14/12/2026, 12:00 (30 min até ali; volta não confirmada)'
    );
    expect(plain.out.join('')).not.toContain('em andamento');
    expect(plain.out.join('')).not.toContain('fim:');

    const json = makeIO(fakeFetch(fixture));
    expect(await run(['incidents', '--json'], json.io)).toBe(EXIT_PROBLEM);
    const { incidents } = readView(json.out);
    expect(incidents.map((row) => row.open)).toEqual([false, true]);
    for (const row of incidents) {
      expect(row).toMatchObject({
        status: 'unread',
        end: null,
        observedUntil: lastReadAt,
        durationMs: 30 * minute,
      });
    }
    const ended = makeIO(fakeFetch({ ...fixture, runs: fixture.runs.slice(0, 1) }));
    expect(await run(['incidents'], ended.io)).toBe(EXIT_OK);
  });

  it('avisa sobre cobertura menor que o período pedido, mesmo com leitura recente', async () => {
    const since = '2026-12-14T00:00:00Z';
    const fixture = { ...ARCHIVE, since, runs: [] };
    const { io, out, err } = makeIO(fakeFetch(fixture));
    expect(await run(['incidents', '--json'], io)).toBe(EXIT_PROBLEM);
    expect(readView(out)).toMatchObject({
      stale: false,
      incomplete: true,
      coveredFrom: new Date(since).toISOString(),
      warnings: err,
    });
    expect(err.join('')).toContain('o arquivo só cobre desde 13/12/2026, 21:00');
  });

  it('mostra início da leitura por serviço, só dentro dos filtros escolhidos', async () => {
    const fixture = {
      ...ARCHIVE,
      runs: [],
      readSince: {
        'NFe:MT': START,
        'CTe:MT': '2026-12-01T00:00:00Z',
        'NFe:SP': END,
      },
    };
    const json = makeIO(fakeFetch(fixture));
    expect(await run(['incidents', 'MT', '--doc=nfe,cte', '--json'], json.io)).toBe(EXIT_PROBLEM);
    const view = readView(json.out);
    expect(view.lateReadings).toEqual([{ uf: 'MT', document: 'NFe', since: START }]);
    expect(json.err.join('')).toContain('NF-e em MT desde 14/12/2026, 11:30');
    expect(json.err.join('')).not.toContain('NF-e em SP');
    const old = makeIO(fakeFetch(fixture));
    expect(await run(['incidents', 'MT', '--doc=cte'], old.io)).toBe(EXIT_OK);
  });

  it('data futura não vira confirmação de que a leitura está atual', async () => {
    const fixture = { ...ARCHIVE, updatedAt: new Date(NOW + minute).toISOString(), runs: [OPEN] };
    const { io, out, err } = makeIO(fakeFetch(fixture));
    expect(await run(['incidents', '--json'], io)).toBe(EXIT_PROBLEM);
    expect(readView(out).incidents[0]?.status).toBe('unconfirmed');
    expect(err.join('')).toContain('data da leitura no futuro');
  });
});

describe('incidents: opções e falhas de leitura', () => {
  it('ajuda anuncia o comando e --days', async () => {
    const fetchImpl = vi.fn(fakeFetch(ARCHIVE));
    const { io, out } = makeIO(fetchImpl);
    expect(await run(['incidents', '--help'], io)).toBe(EXIT_OK);
    expect(out.join('')).toContain('monitor-sefaz incidents');
    expect(out.join('')).toContain('padrão 7, de 1 a 90');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(parseArgs(['incidents', '--days', '3'])).toMatchObject({ days: 3 });
    expect(parseArgs(['incidents', '--days=90'])).toMatchObject({ days: 90 });
  });

  it.each([
    ['--days=0'],
    ['--days=-1'],
    ['--days=91'],
    ['--days=1.5'],
    ['--days=NaN'],
    ['--days=Infinity'],
    ['--days=0x10'],
    ['--days='],
    ['--days'],
    ['--days=1', '--days', '2'],
    ['--interval', '60'],
    ['--max-wait=2'],
    ['--until-ok'],
    ['--accept-contingency'],
    ['--doc', 'nfse'],
    ['--doc', 'nfe,nfse'],
    ['--doc', 'invalid'],
    ['--doc', 'nfe,'],
    ['XX'],
    [''],
    ['--url', 'localhost:8080'],
  ])('recusa opções inválidas (%s) antes de ler', async (...args) => {
    const fetchImpl = vi.fn(fakeFetch(ARCHIVE));
    const { io, err, out } = makeIO(fetchImpl);
    expect(await run(['incidents', ...args], io)).toBe(EXIT_ERROR);
    expect(out).toEqual([]);
    expect(err.length).toBeGreaterThan(0);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each(['status', 'watch'])('recusa --days em %s sem ler', async (command) => {
    const fetchImpl = vi.fn(fakeFetch(ARCHIVE));
    const { io, err } = makeIO(fetchImpl);
    expect(await run([command, '--days=3'], io)).toBe(EXIT_ERROR);
    expect(err.join('')).toContain('--days vale só em incidents');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('respeita a URL alternativa, inclusive subdiretório e autenticação', async () => {
    const fetchImpl = vi.fn(fakeFetch(ARCHIVE));
    const { io } = makeIO(fetchImpl);
    expect(
      await run(['incidents', '--url', 'https://teste:senha@example.test/meu-monitor'], io)
    ).toBe(EXIT_PROBLEM);
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://example.test/meu-monitor/data/incidents.json');
    expect(new Headers(init?.headers).get('authorization')).toBe(
      `Basic ${Buffer.from('teste:senha').toString('base64')}`
    );
  });

  it('HTTP 404 ou corpo que não é JSON não vira período vazio', async () => {
    for (const fetchImpl of [
      fakeFetch({}, 404),
      (async () => new Response('<html>Login</html>')) as typeof fetch,
      (async () => {
        throw new Error('sem rede');
      }) as typeof fetch,
    ]) {
      const { io, out, err } = makeIO(fetchImpl);
      expect(await run(['incidents', '--json'], io)).toBe(EXIT_ERROR);
      expect(out).toEqual([]);
      expect(err.join('')).toContain('Não foi possível ler as ocorrências');
    }
  });

  it.each([
    null,
    { ...ARCHIVE, v: 2 },
    { ...ARCHIVE, since: 'inválido' },
    { ...ARCHIVE, since: '2026-12-16T00:00:00Z' },
    { ...ARCHIVE, updatedAt: '2026-12-15' },
    { ...ARCHIVE, runs: {} },
    { ...ARCHIVE, runs: [DOWN, null] },
    { ...ARCHIVE, runs: [{ ...DOWN, id: 'NFe' }] },
    { ...ARCHIVE, runs: [{ ...DOWN, state: 'ERROR' }] },
    { ...ARCHIVE, runs: [{ ...DOWN, end: '2026-12-13T00:00:00Z' }] },
    { ...ARCHIVE, runs: [{ ...DOWN, end: '2026-12-16T00:00:00Z' }] },
    { ...ARCHIVE, runs: [{ ...DOWN, lastReadAt: 'inválido' }] },
    { ...ARCHIVE, runs: [{ ...DOWN, lastReadAt: START }] },
    { ...ARCHIVE, readSince: [] },
    { ...ARCHIVE, readSince: { 'NFe:MT': 'inválido' } },
  ])('arquivo inválido (%j) retorna erro, sem afirmar ausência de ocorrência', async (fixture) => {
    const { io, out, err } = makeIO(fakeFetch(fixture));
    expect(await run(['incidents'], io)).toBe(EXIT_ERROR);
    expect(out).toEqual([]);
    expect(err.join('')).toContain('incidents.json veio num formato inesperado');
  });
});
