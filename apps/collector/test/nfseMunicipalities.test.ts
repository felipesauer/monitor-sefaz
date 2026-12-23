import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ALL_UFS } from '@monitor-sefaz/catalog';
import {
  nfseMunicipalitiesFileSchema,
  type NfseMunicipalitiesFileDTO,
} from '@monitor-sefaz/contracts';
import { MUNICIPALITY_NAMES } from '../src/municipalityNames.js';
import {
  ADHESION_API,
  ADHESION_PAGE,
  findAdhesionSheet,
  loadMunicipalities,
  loadMunicipalitiesState,
  parseMunicipalities,
  readableName,
  rejectMunicipalities,
  shouldReadMunicipalities,
  updateMunicipalities,
  type Fetch,
  type MunicipalitiesState,
} from '../src/nfseMunicipalities.js';
import { xlsx } from './helpers/xlsx.js';

const NOW = new Date('2026-12-23T12:00:00.000Z');
const DAY = 24 * 60 * 60_000;
const HEADER = [
  'Regiao',
  'UF',
  'NomeMunicipio',
  'CNPJ',
  'StatusConvenioSEFIN',
  'AderenteAmbienteNacional',
  'AderenteEmissorNacional',
  'Início de Vigência',
];
const row = (
  uf: string,
  name: string,
  agreement = 'Conveniado Ativo',
  issuer = 'Sim',
  since = '01/05/2025'
) => ['Região', uf, name, '26994533000120', agreement, 'Sim', issuer, since];
const ROWS = [
  row('SP', 'SAO PAULO', 'Conveniado Ativo', 'Não', '01/01/2026'),
  row('SP', 'ADAMANTINA'),
  row('BA', 'APORA', 'Conveniado - Nao Ativo', 'Não', '02/11/2026'),
  row('BA', 'MUQUEM DO SAO FRANCISCO', 'Conveniado Ativo', 'Sim', ''),
  row('SE', 'GRACCHO CARDOSO'),
];
/** Numa lista de 5, um convênio ativo sem data já seria demais para publicar. */
const DATED = ROWS.map((cells) => cells.map((text, i) => (i === 7 && !text ? '01/01/2026' : text)));
const SHEET_URL = `${ADHESION_PAGE}/municipios-aderentes-20261124.xlsx`;
const item = (name: string, effective = '2026-11-25T14:15:04+00:00', base = ADHESION_PAGE) => ({
  '@id': `${base}/${name}`,
  '@type': 'File',
  effective,
});

const state = (over: Partial<MunicipalitiesState> = {}): MunicipalitiesState => ({
  ...loadMunicipalitiesState('/não-existe.json'),
  ...over,
});

/** Um gov.br de mentira: a página em JSON e a planilha. */
function govBr(over: { items?: unknown[]; sheet?: Buffer; status?: number } = {}) {
  const asked: { url: string; headers: Record<string, string> }[] = [];
  const fetcher: Fetch = async (url, init) => {
    const headers = init.headers as Record<string, string>;
    asked.push({ url, headers });
    expect(init.redirect).toBe('error');
    if (over.status) return new Response('erro', { status: over.status });
    if (url === ADHESION_API) {
      return Response.json({ items: over.items ?? [item('municipios-aderentes-20261124.xlsx')] });
    }
    if (headers['If-None-Match'] === 'W/"abc"') return new Response(null, { status: 304 });
    return new Response(new Uint8Array(over.sheet ?? xlsx([HEADER, ...DATED])), {
      headers: { etag: 'W/"abc:dtagent10351261123132658aslS"' },
    });
  };
  return { fetcher, asked };
}
const read = (
  published: NfseMunicipalitiesFileDTO | null,
  s: MunicipalitiesState,
  fetcher: Fetch
) => updateMunicipalities(published, s, NOW, fetcher, { minTotal: 5 });

describe('findAdhesionSheet', () => {
  it('pega a planilha mais nova pela data do nome', () => {
    const page = {
      items: [
        item('municipios-aderentes-20260928.xlsx', '2026-12-01T00:00:00+00:00'),
        item('municipios-aderentes-20261124.xlsx'),
        { '@id': `${ADHESION_PAGE}/municipios-aderentes`, '@type': 'Link' },
        item('cronograma-20261201.xlsx'),
      ],
    };
    expect(findAdhesionSheet(page, NOW)).toEqual({ url: SHEET_URL, listDate: '2026-11-24' });
  });

  it('sem data que exista no nome, usa a de publicação', () => {
    for (const name of [
      'municipios.xlsx',
      'municipios-20261345.xlsx',
      'municipios-20991231.xlsx',
    ]) {
      expect(findAdhesionSheet({ items: [item(name)] }, NOW)?.listDate).toBe('2026-11-25');
    }
    expect(findAdhesionSheet({ items: [item('municipios.xlsx', 'ontem')] }, NOW)).toBeNull();
  });

  it('só aceita planilha da própria pasta, no www.gov.br', () => {
    const bad = [
      item('a-20261124.xlsx', undefined, 'https://www.gov.br.exemplo.com/nfse/x'),
      item(
        'a-20261124.xlsx',
        undefined,
        'http://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes'
      ),
      item('../../outro/a-20261124.xlsx'),
      item('a-20261124.xlsx?x=.xlsx'),
      item('a-20261124.xlsx/@@download/b.xlsx'),
      item('municipios-20261124.pdf'),
      { '@id': 7 },
      null,
    ];
    expect(findAdhesionSheet({ items: bad }, NOW)).toBeNull();
    for (const page of [null, [], {}, { items: 'x' }])
      expect(findAdhesionSheet(page, NOW)).toBeNull();
  });
});

describe('parseMunicipalities', () => {
  it('separa quem só aderiu de quem opera, e quem habilitou o emissor nacional', () => {
    expect(parseMunicipalities(xlsx([HEADER, ...ROWS]))).toEqual({
      ufs: {
        BA: [
          ['Aporá', 'inactive', '2026-11-02'],
          ['Muquém do São Francisco', 'issuer', null],
        ],
        SE: [['Graccho Cardoso', 'issuer', '2025-05-01']],
        SP: [
          ['Adamantina', 'issuer', '2025-05-01'],
          ['São Paulo', 'active', '2026-01-01'],
        ],
      },
      total: 5,
      unreadable: 0,
    });
  });

  it('acha as colunas pelo nome, em qualquer ordem, e lê a data em número do Excel', () => {
    const rows = [HEADER, row('SP', 'ADAMANTINA', undefined, undefined, '45987')];
    const turned = rows.map((cells) => [...cells].reverse());
    expect(parseMunicipalities(xlsx(turned)).ufs.SP).toEqual([
      ['Adamantina', 'issuer', '2025-11-26'],
    ]);
  });

  it('falha quando uma coluna muda de nome', () => {
    const header = HEADER.map((c) => (c === 'StatusConvenioSEFIN' ? 'Convenio' : c));
    expect(() => parseMunicipalities(xlsx([header, ...ROWS]))).toThrow('colunas esperadas');
  });

  it('conta como ilegível a linha com valor desconhecido, data impossível ou repetida', () => {
    const parsed = parseMunicipalities(
      xlsx([
        HEADER,
        row('SP', 'ADAMANTINA'),
        row('SP', 'Adamantina'),
        row('XX', 'LUGAR NENHUM'),
        row('SP', ''),
        row('SP', 'ADOLFO', 'Em análise'),
        row('SP', 'AGUAI', undefined, 'Talvez'),
        row('SP', 'AGUDOS', undefined, undefined, '31/02/2026'),
        ['', '', '', '', '', '', '', ''],
      ])
    );
    expect(parsed).toMatchObject({ total: 1, unreadable: 6 });
  });
});

describe('readableName', () => {
  it('põe os acentos pela tabela oficial, sem trocar a grafia do nome', () => {
    expect(readableName('RO', "ALTA FLORESTA D'OESTE")).toBe("Alta Floresta D'Oeste");
    expect(readableName('PR', 'MUNHOZ DE MELLO')).toBe('Munhoz de Mello');
    expect(readableName('TO', 'SAO VALERIO DA NATIVIDADE')).toBe('São Valério da Natividade');
    expect(readableName('PR', 'MUNHOZ DE MELO')).toBe('Munhoz de Melo');
    // O nome é procurado só na própria UF: em RO não há Adamantina.
    expect(readableName('RO', 'ADAMANTINA')).toBe('ADAMANTINA');
  });

  it('a tabela tem as 27 UFs e os 5.570 municípios dela', () => {
    expect(Object.keys(MUNICIPALITY_NAMES).sort()).toEqual([...ALL_UFS].sort());
    const names = Object.values(MUNICIPALITY_NAMES).flatMap((names) => names.split('|'));
    expect(names).toHaveLength(5_570);
    expect(names.every((n) => n === n.trim() && n.length > 1)).toBe(true);
  });
});

describe('rejectMunicipalities', () => {
  const list = (active: number, inactive = 0, undated = 0) => ({
    ufs: {
      SP: [
        ...Array.from({ length: active }, (_, i) => [
          `A${i}`,
          'active' as const,
          i < undated ? null : '2026-01-01',
        ]),
        ...Array.from({ length: inactive }, (_, i) => [`I${i}`, 'inactive' as const, null]),
      ] as [string, 'active' | 'inactive', string | null][],
    },
    total: active + inactive,
    unreadable: 0,
  });
  const before = {
    v: 1 as const,
    listDate: '2026-11-24',
    checkedAt: NOW.toISOString(),
    sourceUrl: SHEET_URL,
    ufs: list(1_000).ufs,
  };

  it('aceita a primeira lista, a igual e a que perde pouco', () => {
    expect(rejectMunicipalities(list(1_000), null, 900)).toBeNull();
    expect(rejectMunicipalities(list(1_000), before, 900)).toBeNull();
    expect(rejectMunicipalities(list(960), before, 900)).toBeNull();
  });

  it('recusa a queda brusca de linhas ou de convênios ativos', () => {
    expect(rejectMunicipalities(list(940), before, 900)).toBe('de 1000 para 940 municípios');
    expect(rejectMunicipalities(list(800, 200), before, 900)).toBe(
      'de 1000 para 800 convênios ativos'
    );
    expect(rejectMunicipalities(list(4_999), null)).toBe('só 4999 municípios');
  });

  it('recusa muita linha ilegível e a coluna de vigência esvaziada', () => {
    expect(rejectMunicipalities({ ...list(1_000), unreadable: 20 }, null, 900)).toBe(
      '20 linhas fora do formato'
    );
    expect(rejectMunicipalities({ ...list(1_000), unreadable: 5 }, null, 900)).toBeNull();
    expect(rejectMunicipalities(list(1_000, 0, 60), null, 900)).toBe(
      '60 convênios ativos sem data de vigência'
    );
  });
});

describe('updateMunicipalities', () => {
  it('lê a lista, baixando a planilha pelo endereço de download', async () => {
    const { fetcher, asked } = govBr();
    const update = await read(null, state(), fetcher);
    expect(update.ok).toBe(true);
    expect(update.note).toBe('lista de 2026-11-24 com 5 municípios, 4 com convênio ativo');
    expect(nfseMunicipalitiesFileSchema.parse(update.file)).toMatchObject({
      listDate: '2026-11-24',
      checkedAt: NOW.toISOString(),
      sourceUrl: SHEET_URL,
    });
    // O CNPJ da planilha não vai para o site.
    expect(JSON.stringify(update.file)).not.toContain('26994533000120');
    expect(asked.map((a) => a.url)).toEqual([ADHESION_API, `${SHEET_URL}/@@download/file`]);
    expect(asked[1]!.headers['User-Agent']).toContain('monitor-sefaz');
    expect(asked[1]!.headers).not.toHaveProperty('If-None-Match');
    expect(update.state).toMatchObject({ url: SHEET_URL, etag: 'W/"abc"', failures: 0 });
  });

  it('não baixa de novo a mesma planilha, e só anota a conferência', async () => {
    const first = await read(null, state(), govBr().fetcher);
    const old = { ...first.file!, checkedAt: '2026-12-16T00:00:00.000Z' };
    const second = await read(old, first.state, govBr().fetcher);
    expect(second.note).toBe('a lista de 2026-11-24 segue a mais nova');
    expect(second.file).toEqual({ ...old, checkedAt: NOW.toISOString() });
  });

  it('baixa inteira quando a planilha é outra, a leitura mudou ou não há lista publicada', async () => {
    const first = await read(null, state(), govBr().fetcher);
    const file = first.file!;
    const cases = [
      read(null, first.state, govBr().fetcher),
      read(file, { ...first.state, reader: 0 }, govBr().fetcher),
      read(
        file,
        first.state,
        govBr({ items: [item('municipios-aderentes-20261220.xlsx')] }).fetcher
      ),
    ];
    for (const update of await Promise.all(cases)) expect(update.note).toMatch(/^lista de/);
  });

  it('com a fonte fora, mantém a última lista e conta a falha', async () => {
    const { file, state: ok } = await read(null, state(), govBr().fetcher);
    const down: Fetch = async () => {
      throw new TypeError('fetch failed', { cause: new Error('ECONNRESET') });
    };
    const first = await read(file, ok, down);
    expect(first).toMatchObject({ ok: false, file });
    expect(first.note).toBe(
      'falhou pela 1ª vez seguida (fetch failed (ECONNRESET)); fica a lista de 2026-11-24'
    );
    const second = await read(file, first.state, govBr({ status: 503 }).fetcher);
    expect(second.state).toMatchObject({
      failures: 2,
      failedAt: NOW.toISOString(),
      etag: 'W/"abc"',
    });
    expect(second.note).toContain('HTTP 503');
    const back = await read(file, second.state, govBr().fetcher);
    expect(back).toMatchObject({ ok: true, state: { failures: 0, failedAt: '' } });
  });

  it('mantém a última quando a planilha encolhe, muda de coluna ou vem outra coisa', async () => {
    const { file } = await read(null, state(), govBr().fetcher);
    const cases: [Parameters<typeof govBr>[0], string][] = [
      [{ sheet: xlsx([HEADER, ...DATED.slice(0, 3)]) }, 'recusada: só 3 municípios'],
      [{ sheet: xlsx([HEADER.map((c) => `${c} novo`), ...DATED]) }, 'colunas esperadas'],
      [{ sheet: Buffer.from('<html>') }, 'não é um ZIP'],
      [{ items: [] }, 'nenhuma planilha'],
    ];
    for (const [over, reason] of cases) {
      const update = await read(file, state(), govBr(over).fetcher);
      expect(update).toMatchObject({ ok: false, file });
      expect(update.note).toContain(reason);
    }
  });

  it('para de baixar no teto de bytes e no prazo', async () => {
    let sent = 0;
    const endless: Fetch = async () =>
      new Response(
        new ReadableStream({
          pull(c) {
            sent += 1;
            c.enqueue(new Uint8Array(500_000));
          },
        })
      );
    expect((await read(null, state(), endless)).note).toContain('mais de 2000000 bytes');
    expect(sent).toBeLessThan(10);

    const silent: Fetch = (_url, init) =>
      new Promise((_, reject) =>
        init.signal!.addEventListener('abort', () => reject(init.signal!.reason as Error))
      );
    const late = await updateMunicipalities(null, state(), NOW, silent, { timeoutMs: 20 });
    expect(late).toMatchObject({ ok: false, file: null });
    expect(late.note).toContain('ainda não há lista');
  });
});

describe('shouldReadMunicipalities', () => {
  const published = (daysAgo: number) =>
    ({
      checkedAt: new Date(NOW.getTime() - daysAgo * DAY).toISOString(),
    }) as NfseMunicipalitiesFileDTO;
  const failed = (failures: number, hoursAgo: number) =>
    state({ failures, failedAt: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString() });

  it('lê uma vez por semana', () => {
    expect(shouldReadMunicipalities(null, state(), NOW.getTime())).toBe(true);
    expect(shouldReadMunicipalities(published(6.9), state(), NOW.getTime())).toBe(false);
    expect(shouldReadMunicipalities(published(7), state(), NOW.getTime())).toBe(true);
  });

  it('depois de uma falha, tenta nas rodadas seguintes e, insistindo, de 6 em 6 horas', () => {
    expect(shouldReadMunicipalities(published(8), failed(3, 0.1), NOW.getTime())).toBe(true);
    expect(shouldReadMunicipalities(published(8), failed(4, 0.1), NOW.getTime())).toBe(false);
    expect(shouldReadMunicipalities(null, failed(4, 5), NOW.getTime())).toBe(false);
    expect(shouldReadMunicipalities(null, failed(4, 6), NOW.getTime())).toBe(true);
  });

  it('relê logo quando a forma de ler mudou', () => {
    expect(shouldReadMunicipalities(published(1), state({ reader: 0 }), NOW.getTime())).toBe(true);
  });
});

describe('arquivos da coleta', () => {
  it('sem arquivo, ou com um que não serve, recomeça sem lista', () => {
    const dir = mkdtempSync(join(tmpdir(), 'municipios-'));
    const path = join(dir, 'x.json');
    const warn = vi.fn();
    expect(loadMunicipalities(path, warn)).toBeNull();
    expect(warn).not.toHaveBeenCalled();
    writeFileSync(path, '{"v":1,"ufs":{"SP":[["Adamantina","talvez",null]]}}');
    expect(loadMunicipalities(path, warn)).toBeNull();
    writeFileSync(path, '{"failures":"muitas","url":3}');
    expect(loadMunicipalitiesState(path, warn)).toMatchObject({ failures: 0, url: '', reader: 0 });
  });
});
