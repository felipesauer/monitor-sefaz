import { describe, expect, it, vi } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { NewsFileDTO, NewsItemDTO } from '@monitor-sefaz/contracts';
import {
  addRollouts,
  isNetworkError,
  MAX_NOTE_ATTEMPTS,
  parseRolloutTable,
  ROLLOUT_BUDGET_MS,
} from '../src/rollout.js';
import { ACTS_LABEL } from '../src/newsSources.js';
import { IMAGE_ONLY } from '../src/actContent.js';

import { CTE_TABLE, JOINT_TABLE, NFCOM_TABLE, NFE_TABLE } from './fixtures/noteTables.js';

const cell = (x: number, y: number, width: number, str: string) => ({ x, y, width, str });

/** O cabeçalho da tabela, nas posições da NT 2026.002 do BP-e. */
const HEADER = [
  cell(73, 715, 24, 'Versão'),
  cell(199, 715, 89, 'Histórico de atualizações'),
  cell(395, 715, 43, 'Implantação'),
  cell(392, 705, 49, 'Homologação'),
  cell(464, 715, 43, 'Implantação'),
  cell(469, 705, 34, 'Produção'),
];

describe('parseRolloutTable', () => {
  it('lê cada data na coluna certa, mesmo quando a de produção quebra em duas linhas', () => {
    const rows = parseRolloutTable([
      [
        ...HEADER,
        cell(78, 693, 14, '1.00'),
        cell(129, 693, 183, 'Obrigatoriedade do preenchimento'),
        cell(398, 693, 37, '01/07/2026'),
        cell(467, 693, 37, '03/08/2026'),
        cell(78, 677, 14, '1.00'),
        cell(129, 677, 214, 'Campo da inscrição SUFRAMA'),
        cell(398, 677, 37, '03/08/2026'),
        cell(467, 677, 37, '31/08/2026'),
        cell(78, 629, 14, '1.01'),
        cell(397, 629, 39, 'Implantada'),
        cell(459, 629, 54, 'Implementação'),
        cell(475, 619, 21, 'futura'),
        cell(71, 572, 7, '1'),
      ],
    ]);
    expect(rows).toEqual([
      {
        version: '1.00',
        scope: 'Obrigatoriedade do preenchimento',
        homologation: '01/07/2026',
        production: '03/08/2026',
      },
      {
        version: '1.00',
        scope: 'Campo da inscrição SUFRAMA',
        homologation: '03/08/2026',
        production: '31/08/2026',
      },
      {
        version: '1.01',
        scope: null,
        homologation: 'Implantada',
        production: 'Implementação futura',
      },
    ]);
  });

  it('segue a tabela na página seguinte e aceita a data por extenso', () => {
    const rows = parseRolloutTable([
      [cell(71, 681, 184, 'Sumário')],
      [...HEADER, cell(78, 693, 14, '1.00')],
      [
        cell(78, 740, 14, '1.14 a'),
        cell(395, 740, 44, '06 abril 2026'),
        cell(463, 740, 46, '04 maio 2026'),
      ],
      [cell(71, 700, 90, 'Introdução')],
    ]);
    expect(rows).toEqual([
      {
        version: '1.14 a',
        scope: null,
        homologation: '06 abril 2026',
        production: '04 maio 2026',
      },
    ]);
  });

  it('sem a tabela, devolve lista vazia', () => {
    expect(parseRolloutTable([[cell(71, 700, 90, 'Introdução')]])).toEqual([]);
  });

  const dates = ({ pages, rules }: typeof NFE_TABLE) =>
    parseRolloutTable(pages, rules).map((r) => [r.version, r.homologation, r.production]);

  it('na NF-e, deixa de fora a data riscada e separa as linhas de uma mesma versão', () => {
    const rows = parseRolloutTable(NFE_TABLE.pages, NFE_TABLE.rules);
    expect(dates(NFE_TABLE)).toEqual([
      ['1.00', 'Até 26/10/2026', null],
      ['1.00', '01/02/2027', '01/03/2027'],
      ['1.01', 'Até 26/10/2026', null],
      ['1.01', 'Implementação Futura', 'Implementação Futura'],
      ['1.02', null, '14/12/2026'],
    ]);
    expect(rows[1]!.scope).toBe('Regra de validação incluída: NB01-30.');
    expect(rows[0]!.scope!.length).toBeLessThanOrEqual(160);
    expect(rows[4]!.scope).toBeNull();
  });

  it('entende a coluna de homologação chamada de "Teste", como nas NTs mais antigas', () => {
    const pages = NFE_TABLE.pages.map((page) =>
      page.map((c) => (c.str === 'Homologação' ? { ...c, str: 'Teste' } : c))
    );
    expect(parseRolloutTable(pages, NFE_TABLE.rules)).toHaveLength(5);
  });

  it('na NT conjunta do MDF-e e da DC-e, junta o cabeçalho quebrado no hífen', () => {
    expect(dates(JOINT_TABLE)).toEqual([['1.00', '06/04/2026', '06/07/2026']]);
  });

  it('na NFCom, lê a versão sem data marcada e a já implantada', () => {
    expect(dates(NFCOM_TABLE)).toEqual([
      ['1.00', 'Implementação Futura', 'Implementação Futura'],
      ['1.01', 'Implantada', '14/12/2026'],
    ]);
  });

  it('no CT-e, segue a tabela que continua na outra página', () => {
    expect(dates(CTE_TABLE)).toEqual([
      ['1.12 a', 'Já implantado', 'Já implantado'],
      ['1.13', '03/02/2026', '02/03/2026'],
      ['1.14 a', '06/04/2026', '04/05/2026'],
      ['1.14b', '04/05/2026', 'Até 15/05/2026'],
    ]);
  });
});

const note = (id: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id,
  title: `Nota Técnica ${id}`,
  link: `https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=${id}`,
  source: 'Portal do CT-e',
  category: 'technical-note',
  documents: [DocumentType.BPe],
  publishedAt: '2026-12-07',
  firstSeenAt: '2026-12-07T12:00:00.000Z',
  ...over,
});

describe('addRollouts', () => {
  const details = {
    rollout: [{ version: '1.00', scope: null, homologation: '02/2027', production: '03/2027' }],
    taxReform: true,
    note: { impact: ['tax' as const], changes: ['Cria o evento'], events: [], rules: [] },
  };
  const feed = (items: NewsItemDTO[]): NewsFileDTO => ({
    updatedAt: '2026-12-18T12:00:00.000Z',
    items,
  });

  it('lê só as NTs que ainda não foram lidas', async () => {
    const download = vi.fn(() => Promise.resolve(new Uint8Array([1])));
    const result = await addRollouts(
      feed([
        note('nova'),
        note('lida', { note: { impact: [], changes: [], events: [], rules: [] } }),
        note('nfe', { documents: [DocumentType.NFe], rollout: [] }),
        note('aviso', { category: 'news' }),
      ]),
      download,
      () => Promise.resolve(details)
    );
    expect(download.mock.calls).toEqual([
      ['https://www.cte.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=nova'],
    ]);
    expect(result.added).toBe(1);
    expect(result.feed.items[0]).toMatchObject(details);
  });

  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const nfe = (id: string, over: Partial<NewsItemDTO> = {}) =>
    note(id, { documents: [DocumentType.NFe], ...over });
  const ids = (download: ReturnType<typeof vi.fn>) =>
    download.mock.calls.map(([url]) => String(url).split('=')[1] ?? '');
  const pdf = () => Promise.resolve(new Uint8Array([1]));

  it('dos outros documentos guarda só as datas e quando foram lidas', async () => {
    const result = await addRollouts(
      feed([nfe('a')]),
      pdf,
      () => Promise.resolve(details),
      8,
      () => now
    );
    expect(result.feed.items[0]).toEqual({
      ...nfe('a'),
      rollout: details.rollout,
      rolloutReadAt: '2026-12-18T12:00:00.000Z',
    });
  });

  it('lê a versão mais nova de cada NT dos outros documentos, e não as antigas', async () => {
    const download = vi.fn(pdf);
    await addRollouts(
      feed([
        nfe('nova', { title: 'Nota Técnica 2026.008 v1.02' }),
        nfe('trocada', { title: 'Nota Técnica 2026.008 v1.01' }),
        nfe('velha', { title: 'Nota Técnica 2021.002 v1.12', publishedAt: '2024-01-24' }),
      ]),
      download,
      () => Promise.resolve(details),
      8,
      () => now
    );
    expect(ids(download)).toEqual(['nova']);
  });

  it('a carga dos outros documentos não passa na frente do BP-e e se espalha por rodadas', async () => {
    let current = feed([...['n1', 'n2', 'n3'].map((id) => nfe(id)), note('bpe')]);
    const rounds: string[][] = [];
    for (let round = 0; round < 3; round += 1) {
      const download = vi.fn(pdf);
      current = (await addRollouts(current, download, () => Promise.resolve(details), 2)).feed;
      rounds.push(ids(download));
    }
    expect(rounds).toEqual([['bpe', 'n1'], ['n2', 'n3'], []]);
  });

  it('um portal fora do ar não impede a leitura dos outros', async () => {
    const svrs =
      'https://dfe-portal.svrs.rs.gov.br/Mdfe/DownloadArquivoEstatico/?nomeArquivo=x.pdf';
    const download = vi.fn((url: string) =>
      url === svrs ? pdf() : Promise.reject(new Error('timeout'))
    );
    const result = await addRollouts(
      feed([
        ...['a', 'b', 'c', 'd'].map((id) => nfe(id)),
        note('mdfe', { documents: [DocumentType.MDFe], link: svrs }),
      ]),
      download,
      () => Promise.resolve(details)
    );
    expect(download).toHaveBeenCalledTimes(4);
    expect(result.feed.items[4]!.rollout).toEqual(details.rollout);
  });

  it('para quando o tempo da rodada acaba', async () => {
    let time = now;
    const download = vi.fn(() => {
      time += ROLLOUT_BUDGET_MS / 2;
      return pdf();
    });
    await addRollouts(
      feed(['a', 'b', 'c', 'd'].map((id) => nfe(id))),
      download,
      () => Promise.resolve(details),
      8,
      () => time
    );
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('uma tabela grande demais para ser o histórico fica sem data', async () => {
    const rows = Array.from({ length: 200 }, () => details.rollout[0]!);
    const result = await addRollouts(feed([nfe('a')]), pdf, () =>
      Promise.resolve({ ...details, rollout: rows })
    );
    expect(result.feed.items[0]!.rollout).toEqual([]);
  });

  it('a NT que falha fica sem cronograma, para a próxima rodada, e não derruba as outras', async () => {
    const download = (url: string) =>
      url.endsWith('ruim')
        ? Promise.reject(new Error('timeout'))
        : Promise.resolve(new Uint8Array([1]));
    const result = await addRollouts(feed([note('ruim'), note('boa')]), download, () =>
      Promise.resolve(details)
    );
    expect(result.failed).toEqual(['Nota Técnica ruim: timeout']);
    expect(result.feed.items[0]!.rollout).toBeUndefined();
    expect(result.feed.items[1]!.rollout).toEqual(details.rollout);
  });

  it('com o portal fora, para depois de três falhas seguidas', async () => {
    const download = vi.fn(() => Promise.reject(new Error('timeout')));
    await addRollouts(feed(['a', 'b', 'c', 'd', 'e'].map((id) => note(id))), download);
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('não baixa link que não é arquivo de um portal oficial', async () => {
    const download = vi.fn(() => Promise.resolve(new Uint8Array([1])));
    const result = await addRollouts(
      feed([
        note('fora', { link: 'https://exemplo.com/nt.pdf' }),
        note('pagina', { link: 'https://www.cte.fazenda.gov.br/portal/listaConteudo.aspx' }),
        note('interno', { link: 'http://169.254.169.254/latest/meta-data/x.pdf' }),
      ]),
      download,
      () => Promise.resolve(details)
    );
    expect(download).not.toHaveBeenCalled();
    expect(result.added).toBe(0);
  });

  it('conta as falhas de cada PDF e desiste depois de MAX_NOTE_ATTEMPTS', async () => {
    const download = vi.fn(() => Promise.resolve(null));
    let current = feed([note('quebrada')]);
    for (let round = 0; round < MAX_NOTE_ATTEMPTS + 2; round += 1) {
      current = (await addRollouts(current, download, () => Promise.resolve(details))).feed;
    }
    expect(download).toHaveBeenCalledTimes(MAX_NOTE_ATTEMPTS);
    expect(current.items[0]).toMatchObject({ noteAttempts: MAX_NOTE_ATTEMPTS });
    expect(current.items[0]!.note).toBeUndefined();
  });

  it('timeout ou rede inalcançável não gasta tentativa: a NT segue na fila', async () => {
    const offline = Object.assign(new Error('timeout of 30000ms exceeded'), {
      code: 'ECONNABORTED',
    });
    const download = vi.fn(() => Promise.reject(offline));
    let current = feed([note('longe', { noteAttempts: 1 })]);
    for (let round = 0; round < MAX_NOTE_ATTEMPTS + 2; round += 1) {
      const result = await addRollouts(current, download, () => Promise.resolve(details));
      expect(result.failed).toEqual(['Nota Técnica longe: timeout of 30000ms exceeded']);
      current = result.feed;
    }
    expect(download).toHaveBeenCalledTimes(MAX_NOTE_ATTEMPTS + 2);
    expect(current.items[0]).toMatchObject({ noteAttempts: 1 });
    const back = await addRollouts(
      current,
      () => Promise.resolve(new Uint8Array([1])),
      () => Promise.resolve(details)
    );
    expect(back.feed.items[0]!.note).toEqual(details.note);
  });

  it('o PDF que o leitor não entende gasta tentativa', async () => {
    const result = await addRollouts(
      feed([note('ilegivel')]),
      () => Promise.resolve(new Uint8Array([1])),
      () => Promise.reject(new Error('Invalid PDF structure'))
    );
    expect(result.feed.items[0]).toMatchObject({ noteAttempts: 1 });
  });

  it('PDFs quebrados no topo não travam a leitura dos outros nas rodadas seguintes', async () => {
    const download = (url: string) =>
      Promise.resolve(/=n[123]$/.test(url) ? null : new Uint8Array([1]));
    const first = await addRollouts(
      feed(['n1', 'n2', 'n3', 'n4', 'n5'].map((id) => note(id))),
      download,
      () => Promise.resolve(details)
    );
    expect(first.added).toBe(0);
    const second = await addRollouts(first.feed, download, () => Promise.resolve(details));
    expect(second.added).toBe(2);
    expect(second.feed.items.filter((i) => i.note).map((i) => i.id)).toEqual(['n4', 'n5']);
  });

  it('a leitura que dá certo depois de uma falha zera o contador', async () => {
    const result = await addRollouts(
      feed([note('volta', { noteAttempts: 2 })]),
      () => Promise.resolve(new Uint8Array([1])),
      () => Promise.resolve(details)
    );
    expect(result.feed.items[0]).not.toHaveProperty('noteAttempts');
    expect(result.feed.items[0]!.note).toEqual(details.note);
  });

  it('num ato, guarda as datas e a data do cabeçalho e marca o BP-e quando o texto trata dele', async () => {
    const read = vi.fn((_bytes: Uint8Array, act: boolean) =>
      Promise.resolve({
        ...details,
        rollout: [],
        deadlines: [{ what: 'aéreo de passageiros', date: '2027-03-01' }],
        publishedAt: '2026-11-11',
        aboutBpe: act,
      })
    );
    const result = await addRollouts(
      feed([
        note('ato', {
          source: ACTS_LABEL,
          category: 'legislation',
          documents: [],
          publishedAt: null,
        }),
      ]),
      () => Promise.resolve(new Uint8Array([1])),
      read
    );
    expect(read).toHaveBeenCalledWith(expect.any(Uint8Array), true);
    expect(result.feed.items[0]).toMatchObject({
      documents: [DocumentType.BPe],
      deadlines: [{ what: 'aéreo de passageiros', date: '2027-03-01' }],
      publishedAt: '2026-11-11',
    });
  });

  it('relê o ato já lido que ficou sem data e preenche a data do cabeçalho', async () => {
    const lido = { impact: [], changes: ['VI - BP-e'], events: [], rules: [] };
    const read = vi.fn(() =>
      Promise.resolve({ ...details, rollout: [], publishedAt: '2026-11-30', aboutBpe: true })
    );
    const result = await addRollouts(
      feed([
        note('ato13', {
          source: ACTS_LABEL,
          category: 'legislation',
          note: lido,
          publishedAt: null,
        }),
        note('imagem', {
          source: ACTS_LABEL,
          category: 'legislation',
          note: { ...lido, changes: [IMAGE_ONLY] },
          publishedAt: null,
        }),
        note('datado', {
          source: ACTS_LABEL,
          category: 'legislation',
          note: lido,
          publishedAt: '2026-12-09',
        }),
      ]),
      () => Promise.resolve(new Uint8Array([1])),
      read
    );
    expect(read).toHaveBeenCalledTimes(1);
    expect(result.feed.items[0]).toMatchObject({ publishedAt: '2026-11-30' });
    expect(result.feed.items[0]).not.toHaveProperty('noteAttempts');
  });

  it('o ato relido que de novo não traz data gasta tentativa', async () => {
    const lido = { impact: [], changes: ['VI - BP-e'], events: [], rules: [] };
    const result = await addRollouts(
      feed([
        note('ato', { source: ACTS_LABEL, category: 'legislation', note: lido, publishedAt: null }),
      ]),
      () => Promise.resolve(new Uint8Array([1])),
      () => Promise.resolve({ ...details, rollout: [], publishedAt: null, aboutBpe: true })
    );
    expect(result.feed.items[0]).toMatchObject({ noteAttempts: 1, note: lido });
  });

  it('num ato que não trata do BP-e, não acrescenta o documento', async () => {
    const result = await addRollouts(
      feed([note('ato', { source: ACTS_LABEL, category: 'legislation', documents: [] })]),
      () => Promise.resolve(new Uint8Array([1])),
      () => Promise.resolve({ ...details, rollout: [], aboutBpe: false })
    );
    expect(result.feed.items[0]!.documents).toEqual([]);
    expect(result.feed.items[0]).not.toHaveProperty('deadlines');
  });
});

describe('isNetworkError', () => {
  const coded = (code: string) => Object.assign(new Error(code), { code });

  it('reconhece timeout, conexão recusada e rede inalcançável', () => {
    for (const code of ['ECONNABORTED', 'ETIMEDOUT', 'ECONNREFUSED', 'ENETUNREACH', 'ENOTFOUND']) {
      expect(isNetworkError(coded(code))).toBe(true);
    }
  });

  it('reconhece a falha de IPv4 e IPv6 juntas', () => {
    const both = new AggregateError([coded('ETIMEDOUT'), coded('ENETUNREACH')], 'connect');
    expect(isNetworkError(both)).toBe(true);
    expect(isNetworkError(new AggregateError([coded('ETIMEDOUT'), new Error('x')]))).toBe(false);
  });

  it('não confunde erro de leitura ou resposta com erro de rede', () => {
    expect(isNetworkError(new Error('timeout'))).toBe(false);
    expect(isNetworkError(coded('ERR_BAD_RESPONSE'))).toBe(false);
    expect(isNetworkError(new AggregateError([]))).toBe(false);
    expect(isNetworkError('ETIMEDOUT')).toBe(false);
    expect(isNetworkError(null)).toBe(false);
  });
});
