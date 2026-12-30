import { describe, expect, it, vi } from 'vitest';
import type { AgendaView } from '../src/agenda.js';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, run } from '../src/index.js';
import { makeIO, NOW } from './helpers.js';

const AT = '2026-12-15T15:30:00.000Z';

const row = (version: string, homologation: string | null, production: string | null) => ({
  version,
  scope: null as string | null,
  homologation,
  production,
});
const note = (title: string, documents: string[], over: object = {}) => ({
  id: title,
  title,
  link: `https://portal.exemplo/${title.replace(/\D/g, '')}`,
  source: 'Portal',
  category: 'technical-note',
  documents,
  publishedAt: '2026-12-01',
  firstSeenAt: AT,
  ...over,
});
const outage = (over: object = {}) => ({
  id: '1',
  title: 'Parada para atualização do banco',
  link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/1',
  agency: 'SVRS',
  documents: ['NFe'],
  publishedAt: '2026-12-10',
  text: '',
  date: '2026-12-20',
  start: '2026-12-20T10:00:00.000Z',
  end: '2026-12-20T12:00:00.000Z',
  ...over,
});

const NOTES = [
  note('Nota Técnica 2026.011 v1.10', ['NFe'], {
    rollout: [
      { ...row('1.00', '11/12/2026', '18/12/2026'), scope: 'Eventos novos' },
      { ...row('1.10', '16/12/2026', 'até 03/2027'), scope: 'Regras do IBS' },
    ],
  }),
  // A versão antiga tem outra data, que não vale mais.
  note('Nota Técnica 2026.011 v1.00', ['NFe'], {
    publishedAt: '2026-11-01',
    rollout: [row('1.00', null, '17/12/2026')],
  }),
  note('Nota Técnica 2026.004 v1.00', ['CTe'], {
    rollout: [row('1.00', null, '05/01/2027 e 12/01/2027')],
  }),
];

const DATA: Record<string, unknown> = {
  'maintenance.json': { updatedAt: AT, window: null, outages: [outage()], notices: [] },
  'news.json': { updatedAt: AT, items: NOTES },
};
const files = (over: Record<string, unknown> = {}) =>
  vi.fn((async (url) => {
    const body = { ...DATA, ...over }[String(url).split('/data/')[1]!];
    return body === undefined
      ? new Response('fora', { status: 503 })
      : new Response(typeof body === 'string' ? body : JSON.stringify(body));
  }) as typeof fetch);
const maintenance = (over: object) => ({
  'maintenance.json': { ...(DATA['maintenance.json'] as object), ...over },
});
const news = (...items: unknown[]) => ({ 'news.json': { updatedAt: AT, items } });

async function agenda(args: string[], fetchImpl = files()) {
  const { io, out, err } = makeIO(fetchImpl);
  const code = await run(['agenda', ...args], { ...io, now: () => NOW });
  return { code, err, text: out.join('\n'), view: () => JSON.parse(out.join('')) as AgendaView };
}
const listed = (view: AgendaView) => view.entries.map((e) => `${e.date} ${e.type}`);

describe('agenda', () => {
  it('lista as paradas e as datas da versão atual, da mais perto para a mais longe', async () => {
    const { code, text, err } = await agenda([]);
    expect(code).toBe(EXIT_OK);
    expect(err).toEqual([]);
    expect(text.split('\n')).toEqual([
      'Agenda da SEFAZ (todos os documentos) · atualizado em 15/12/2026 às 12:30 (Brasília)',
      'Próxima janela do SVRS: domingo, 20/12/2026, das 7h às 9h. Nem todo domingo tem parada.',
      '  16/12/2026 (amanhã) · Homologação · NF-e, NFC-e · NT 2026.011 v1.10',
      '    Regras do IBS',
      '    https://portal.exemplo/2026011110',
      '  18/12/2026 (em 3 dias) · Produção · NF-e, NFC-e · NT 2026.011 v1.10',
      '    Eventos novos',
      '    A data está na linha de uma versão anterior da nota: confira no PDF.',
      '    https://portal.exemplo/2026011110',
      '  20/12/2026, das 07:00 às 09:00 (em 5 dias) · Parada do SVRS · NF-e: Parada para atualização do banco',
      '    https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/1',
      '  até 03/2027 · Produção · NF-e, NFC-e · NT 2026.011 v1.10',
      '    Regras do IBS',
      '    https://portal.exemplo/2026011110',
      'Notas Técnicas com datas que o monitor não leu; confira no PDF:',
      '  CT-e · Nota Técnica 2026.004 v1.00 · https://portal.exemplo/2026004100',
    ]);
  });

  it('--doc e --days filtram, e a NFC-e usa as notas da NF-e', async () => {
    const all = ['2026-12-16 homologation', '2026-12-18 production', '2026-12-20 maintenance'];
    const days = await agenda(['--days', '5', '--json']);
    expect(listed(days.view())).toEqual(all);
    expect(days.view()).toMatchObject({ days: 5, documents: [], stale: false, warnings: [] });
    expect(listed((await agenda(['--days=4', '--json'])).view())).toEqual(all.slice(0, 2));
    const nfce = (await agenda(['--doc', 'nfce', '--json'])).view();
    expect(listed(nfce)).toEqual([...all.slice(0, 2), '2027-03 production']);
    expect(nfce.unread).toEqual([]);
    const cte = (await agenda(['--doc', 'cte', '--json'])).view();
    expect(cte.entries).toEqual([]);
    expect(cte.unread.map((n) => n.title)).toEqual(['Nota Técnica 2026.004 v1.00']);
  });

  it('a parada sem documento no aviso aparece em qualquer filtro; a que acabou, não', async () => {
    const open = outage({ documents: [], start: null, end: null, date: '2026-12-15' });
    const past = outage({
      date: '2026-12-15',
      start: '2026-12-15T10:00:00.000Z',
      end: '2026-12-15T12:00:00.000Z',
    });
    const { text } = await agenda(['--doc', 'cte'], files(maintenance({ outages: [open, past] })));
    expect(text).toContain('15/12/2026, sem horário claro no aviso (hoje) · Parada do SVRS: ');
    expect(text.match(/Parada do SVRS/g)).toHaveLength(1);
  });

  it('sem nada marcado, diz isso, o período e quando leu', async () => {
    const empty = files({ ...maintenance({ outages: [] }), ...news() });
    const { code, text } = await agenda(['--days', '30'], empty);
    expect(code).toBe(EXIT_OK);
    expect(text).toContain('atualizado em 15/12/2026 às 12:30');
    expect(text).toContain(
      'Nenhuma parada anunciada nem data de Nota Técnica marcada nos próximos 30 dias.'
    );
  });

  it('o quadro de domingo só vale recente e sem parada anunciada no horário', async () => {
    const window = { status: 'clear', text: 'Não há', sunday: '2026-12-20', readAt: AT };
    const portal = async (over: object) =>
      (await agenda(['--json'], files(maintenance(over)))).view().svrsWindow.portal;
    expect(await portal({ window, outages: [] })).toEqual({ status: 'clear', text: 'Não há' });
    expect(await portal({ window })).toBeNull();
    expect(await portal({ window: { ...window, sunday: '2026-12-13' }, outages: [] })).toBeNull();
    const old = { ...window, readAt: '2026-12-15T10:00:00.000Z' };
    expect(await portal({ window: old, outages: [] })).toBeNull();
  });

  it('mostra o aviso do portal que muda as datas da nota', async () => {
    const notice = note('AVISO: adiamento da NT 2026.011', ['NFe'], {
      category: 'news',
      publishedAt: '2026-12-10',
      dateNotice: [{ document: 'NFe', number: '2026.011' }],
    });
    const dated = await agenda([], files(news(...NOTES, notice)));
    expect(dated.text).toContain('Um aviso de 10/12/2026 mexe nas datas desta nota: AVISO');
    const past = note('Nota Técnica 2026.011 v1.10', ['NFe'], {
      rollout: [row('1.10', null, '14/12/2026')],
    });
    const { view } = await agenda(['--json'], files(news(past, notice)));
    expect(view().noticed).toMatchObject([{ title: past.title, notice: { title: notice.title } }]);
  });

  it.each([
    ['maintenance.json fora', { 'maintenance.json': undefined }, '503'],
    ['news.json fora', { 'news.json': undefined }, '503'],
    ['JSON cortado', { 'news.json': '{"updatedAt"' }, 'o news.json veio num formato inesperado'],
    ['sem a lista', { 'maintenance.json': { updatedAt: AT } }, 'maintenance.json veio num formato'],
    ['parada ilegível', maintenance({ outages: [outage({ date: '20/12' })] }), 'maintenance.json'],
    ['publicação ilegível', news({ title: 1 }), 'o news.json veio num formato inesperado'],
  ])('%s é erro, e não "nada marcado"', async (_name, over, message) => {
    const { code, err, text } = await agenda([], files(over));
    expect(code).toBe(EXIT_ERROR);
    expect(err.join('\n')).toContain('Não foi possível ler a agenda');
    expect(err.join('\n')).toContain(message);
    expect(text).toBe('');
  });

  it('leitura velha avisa e sai com 2, no JSON pelo stderr', async () => {
    const old = files(maintenance({ updatedAt: '2026-12-15T10:00:00.000Z' }));
    const human = await agenda([], old);
    expect(human.code).toBe(EXIT_PROBLEM);
    const { code, err, view } = await agenda(['--json'], old);
    expect(code).toBe(EXIT_PROBLEM);
    expect(view().stale).toBe(true);
    expect(err).toEqual(view().warnings);
    expect(human.text).toContain(err[0]);
  });

  it('tira caractere de controle do texto do portal', async () => {
    const odd = outage({ title: 'Parada\u001b[31m\nsério' });
    const { text } = await agenda([], files(maintenance({ outages: [odd] })));
    expect(text).toContain('Parada [31m sério');
    expect(text).not.toContain('\u001b');
  });

  it.each([
    [['MT'], 'não há filtro de UF'],
    [['--doc', 'nfse'], 'não inclui a NFS-e'],
    [['--days', '366'], 'de 1 a 365'],
    [['--accept-contingency'], '--accept-contingency'],
    [['--until-ok'], 'watch'],
  ])('recusa %j sem ler nada', async (args, message) => {
    const fetchImpl = files();
    const { code, err } = await agenda(args, fetchImpl);
    expect(code).toBe(EXIT_ERROR);
    expect(err.join('\n')).toContain(message);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
