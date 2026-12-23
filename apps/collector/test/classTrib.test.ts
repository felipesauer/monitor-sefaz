import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLASS_TRIB_PAGE_URL,
  newsFileSchema,
  type ClassTribFileDTO,
  type NewsFileDTO,
} from '@monitor-sefaz/contracts';
import {
  applyReading,
  CLASS_TRIB_FILE,
  classTribNews,
  isClassTribDue,
  loadClassTrib,
  MAX_CHANGES,
  MAX_CHANGES_BYTES,
  refreshClassTrib,
} from '../src/classTrib.js';
import { diffClassTrib } from '../src/classTribDiff.js';
import { extractTableJson, readClassTribTable } from '../src/classTribTable.js';
import { publicationEvents, reconcileNews } from '../src/news.js';

/** Um recorte da página real de 23/12/2026 e o mesmo recorte com mudanças inventadas. */
const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../packages/core/test/fixtures/cclasstrib/${name}`, import.meta.url),
    'utf8'
  );
const PAGE = fixture('tabela.html');
const CHANGED_PAGE = fixture('tabela-alterada.html');

const HOUR = 60 * 60_000;
const DAY_1 = new Date('2026-12-22T11:00:00.000Z');
const DAY_2 = new Date('2026-12-23T11:00:00.000Z');

/** A página com os dados trocados por `edit`. */
function edited(edit: (data: Record<string, unknown>[]) => unknown): string {
  const data = extractTableJson(PAGE) as Record<string, unknown>[];
  const from = PAGE.indexOf('[', PAGE.indexOf('var dadosOriginais'));
  const to = PAGE.indexOf(';\n', from);
  return PAGE.slice(0, from) + JSON.stringify(edit(data) ?? data) + PAGE.slice(to);
}
const codesOf = (cst: Record<string, unknown>) =>
  cst.ClassificacoesTributarias as Record<string, unknown>[];
const everyCode = (data: Record<string, unknown>[]) => data.flatMap(codesOf);

let path: string;
let logs: string[];
const log = { info: (m: string) => logs.push(m), warn: (m: string) => logs.push(m) };
beforeEach(() => {
  path = join(mkdtempSync(join(tmpdir(), 'cclasstrib-')), CLASS_TRIB_FILE);
  logs = [];
});
const read = (page: string, at: Date) => refreshClassTrib(path, at, async () => page, log);
const saved = () => JSON.parse(readFileSync(path, 'utf8')) as ClassTribFileDTO;

describe('readClassTribTable', () => {
  it('lê os CSTs e os cClassTrib do JSON que está no script', () => {
    const { rows, columns } = readClassTribTable(PAGE);
    expect(rows).toHaveLength(16);
    expect(rows.find((r) => r.code === '200030')).toMatchObject({
      validFrom: '2025-05-05',
      validTo: null,
      ibsReduction: 60,
      cbsReduction: 60,
      annex: 4,
      annexItems: 3,
    });
    expect(columns.cst).toContain('IndExigeTrib');
    expect(columns.classTrib).toContain('IndNfe');
  });

  it('colchete, aspas e barra dentro de um texto não encurtam o JSON', () => {
    const name = 'Lista ]; "final" \\ [ } e "\\"';
    const page = edited((data) => {
      everyCode(data)[0]!.NomeClassTrib = name;
    });
    expect(readClassTribTable(page).rows.find((r) => r.code === '000001')?.name).toBe(name);
  });

  it('não executa o script: um valor que não é JSON é erro', () => {
    const page = 'var dadosOriginais = [globalThis.invadido = true];';
    expect(() => readClassTribTable(page)).toThrow();
    expect(globalThis).not.toHaveProperty('invadido');
  });

  it.each([
    ['sem o JSON', () => '<html>Em manutenção</html>', /dadosOriginais/],
    ['JSON cortado', () => PAGE.slice(0, 9_000), /não termina/],
    ['tabela vazia', () => edited(() => []), /vazia/],
    [
      'campo com outro nome',
      () =>
        edited((data) => {
          for (const row of everyCode(data)) {
            row.PercentualIbs = row.PercRedIbs;
            delete row.PercRedIbs;
          }
        }),
      /000001: PercRedIbs fora do formato/,
    ],
    [
      'número em texto',
      () => edited((data) => void (everyCode(data)[2]!.PercRedCbs = '60,00')),
      /PercRedCbs fora do formato/,
    ],
    [
      'data em outro formato',
      () => edited((data) => void (everyCode(data)[2]!.DthIniVig = '01/01/2026')),
      /DthIniVig fora do formato/,
    ],
    [
      'indicador que não é booleano',
      () => edited((data) => void (everyCode(data)[0]!.IndNfe = 'S')),
      /IndNfe fora do formato/,
    ],
    [
      'código repetido',
      () => edited((data) => void (everyCode(data)[1]!.CodClassTrib = '000001')),
      /repetido/,
    ],
  ])('recusa a página inteira: %s', (_name, page, error) => {
    expect(() => readClassTribTable(page())).toThrow(error);
  });
});

describe('diffClassTrib', () => {
  const at = DAY_2.toISOString();
  const before = readClassTribTable(PAGE);

  it('diz o que entrou, saiu e mudou, e o quê', () => {
    const change = diffClassTrib(before, readClassTribTable(CHANGED_PAGE), at)!;
    expect(change.added).toEqual([{ code: '200099', name: 'Código fictício do teste' }]);
    expect(change.removed.map((r) => r.code)).toEqual(['410003']);
    expect(Object.fromEntries(change.changed.map((r) => [r.code, r.what]))).toEqual({
      '000': ['indicador ligado: ajuste de competência'],
      '000002': [
        'descrição: “Exploração de via, observado o art. 12 da Lei Complementar nº 214, de 2025.” ' +
          '(antes, “Exploração de via, observado o art. 11 da Lei Complementar nº 214, de 2025.”)',
      ],
      '200003': ['lista do anexo: 2 itens (antes, 3)'],
      '200028': [
        'fim da vigência: 31/12/2026 (antes, sem data)',
        'passou a valer para NFC-e',
        'deixou de valer para NFS-e',
      ],
      '200030': ['redução do IBS: 100% (antes, 60%)', 'redução da CBS: 100% (antes, 60%)'],
    });
    expect(change.documents).toContain('NFe');
  });

  it('a DthPublicacao sozinha não é mudança, nem espaço a mais ou a hora de uma data', () => {
    const page = edited((data) => {
      for (const row of everyCode(data)) {
        row.DthPublicacao = '2027-01-15T00:00:00';
        row.NomeClassTrib = ` ${String(row.NomeClassTrib)}\r\n`;
        row.DthIniVig = String(row.DthIniVig).slice(0, 10) + 'T15:52:36.277';
      }
    });
    expect(diffClassTrib(before, readClassTribTable(page), at)).toBeNull();
  });

  it('uma coluna que aparece ou some não faz todos os códigos parecerem mudados', () => {
    const page = edited((data) => {
      for (const row of everyCode(data)) {
        row.IndNovoDoc = true;
        delete row.IndNfse;
        delete row.TipoAliq;
      }
    });
    expect(diffClassTrib(before, readClassTribTable(page), at)).toBeNull();
  });

  it('numa descrição longa, mostra o trecho em volta do que mudou', () => {
    const long = (article: number) =>
      edited(
        (data) =>
          void (everyCode(data)[0]!.NomeClassTrib =
            `${'palavra '.repeat(60)}observado o art. ${article} da lei ${'resto '.repeat(60)}`)
      );
    const change = diffClassTrib(readClassTribTable(long(311)), readClassTribTable(long(312)), at)!;
    const [what] = change.changed[0]!.what;
    expect(what).toMatch(/^descrição: “…palavra .*art\. 312 da lei .*…” \(antes, “…/);
    expect(what!.length).toBeLessThan(350);
  });
});

describe('isClassTribDue', () => {
  const state = (over: Partial<ClassTribFileDTO>): ClassTribFileDTO => ({
    ...loadClassTrib('/nao/existe'),
    ...over,
  });
  const after = (hours: number) => DAY_1.getTime() + hours * HOUR;
  const readAt = DAY_1.toISOString();

  it('lê uma vez a cada 24 horas', () => {
    expect(isClassTribDue(state({}), after(0))).toBe(true);
    expect(isClassTribDue(state({ readAt }), after(23.9))).toBe(false);
    expect(isClassTribDue(state({ readAt }), after(24))).toBe(true);
  });

  it('uma data ilegível ou no futuro não prende a leitura', () => {
    expect(isClassTribDue(state({ readAt: 'ontem' }), after(0))).toBe(true);
    expect(isClassTribDue(state({ readAt }), after(-1))).toBe(true);
  });

  it('depois de três tentativas seguidas, espera seis horas entre uma e outra', () => {
    const failed = (failures: number) => state({ readAt, attemptedAt: readAt, failures });
    expect(isClassTribDue(failed(3), after(0.1))).toBe(true);
    expect(isClassTribDue(failed(4), after(5.9))).toBe(false);
    expect(isClassTribDue(failed(4), after(6))).toBe(true);
  });
});

describe('refreshClassTrib', () => {
  it('a primeira leitura só guarda o ponto de partida', async () => {
    const state = await read(PAGE, DAY_1);
    expect(state).toMatchObject({ since: DAY_1.toISOString(), readAt: DAY_1.toISOString() });
    expect(state.changes).toEqual([]);
    expect(classTribNews(state, DAY_1.getTime())).toEqual([]);
    expect(saved()).toEqual(state);
    expect(logs).toEqual(['cClassTrib: primeira leitura, 16 linhas; só guarda.']);
  });

  it('a leitura seguinte compara e guarda a mudança no histórico', async () => {
    await read(PAGE, DAY_1);
    const state = await read(CHANGED_PAGE, DAY_2);
    expect(state.since).toBe(DAY_1.toISOString());
    expect(state.changes).toHaveLength(1);
    expect(state.changes[0]!.readAt).toBe(DAY_2.toISOString());
    expect(state.rows.map((r) => r.code)).toContain('200099');
  });

  it('não baixa a página de novo antes de 24 horas', async () => {
    const fetchPage = vi.fn(async () => PAGE);
    await refreshClassTrib(path, DAY_1, fetchPage, log);
    await refreshClassTrib(path, new Date(DAY_1.getTime() + 23 * HOUR), fetchPage, log);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(CLASS_TRIB_PAGE_URL);
  });

  it.each([
    ['falha de rede', () => Promise.reject(new Error('ETIMEDOUT')), /ETIMEDOUT/],
    ['formato mudado', async () => PAGE.replace('dadosOriginais', 'dados'), /dadosOriginais/],
    [
      'queda brusca de linhas',
      async () => edited((data) => data.filter((cst) => cst.Cst !== '200')),
      /só 11 linhas, e a leitura anterior tinha 16/,
    ],
  ])('%s: sem mudança, o estado fica e o motivo vai para o log', async (_name, page, reason) => {
    const good = await read(PAGE, DAY_1);
    const state = await refreshClassTrib(path, DAY_2, page, log);
    expect(state).toEqual({ ...good, attemptedAt: DAY_2.toISOString(), failures: 1 });
    expect(saved()).toEqual(state);
    expect(logs.at(-1)).toMatch(reason);

    // A rodada seguinte tenta de novo, e a comparação é com a última leitura boa.
    const later = await read(CHANGED_PAGE, new Date(DAY_2.getTime() + 5 * 60_000));
    expect(later.failures).toBe(0);
    expect(later.changes).toHaveLength(1);
  });

  it('com o arquivo do estado estragado, recomeça do ponto de partida', async () => {
    writeFileSync(path, '{"v":1,"rows":');
    expect((await read(PAGE, DAY_1)).changes).toEqual([]);
    expect(logs[0]).toContain('cclasstrib.json: não deu para ler');
  });

  it('com uma linha guardada fora do formato, mantém o histórico e refaz a base', async () => {
    await read(PAGE, DAY_1);
    const state = await read(CHANGED_PAGE, DAY_2);
    writeFileSync(path, JSON.stringify({ ...state, rows: [{ code: 1 }, ...state.rows] }));
    const next = await read(PAGE, new Date(DAY_2.getTime() + 24 * HOUR));
    expect(next.changes).toEqual(state.changes);
    expect(next.rows).toHaveLength(16);
  });

  it('avisa no log uma coluna nova da tabela', async () => {
    await read(PAGE, DAY_1);
    const page = edited((data) => {
      for (const row of everyCode(data)) row.IndNovoDoc = false;
    });
    await read(page, DAY_2);
    expect(logs).toContain('cClassTrib: colunas mudaram (+IndNovoDoc).');
  });

  it('sem pasta para gravar, não derruba o passo de notícias', async () => {
    path = join(path, 'sem-pasta', CLASS_TRIB_FILE);
    await expect(read(PAGE, DAY_1)).resolves.toBeDefined();
    expect(existsSync(path)).toBe(false);
    expect(logs.at(-1)).toContain('não gravou');
  });
});

describe('applyReading', () => {
  it('limita o histórico em quantidade e em bytes, e sempre fica com a mais nova', () => {
    const base = applyReading(loadClassTrib('/nao/existe'), readClassTribTable(PAGE), 'x').state;
    const old = (bytes: number) => ({
      readAt: 'antes',
      added: [{ code: '200001', name: 'x'.repeat(bytes) }],
      removed: [],
      changed: [],
      documents: [],
    });
    const next = (changes: ClassTribFileDTO['changes']) =>
      applyReading({ ...base, changes }, readClassTribTable(CHANGED_PAGE), 'agora').state.changes;
    expect(next(Array.from({ length: 100 }, () => old(1)))).toHaveLength(MAX_CHANGES);
    const capped = next(Array.from({ length: 10 }, () => old(MAX_CHANGES_BYTES / 4)));
    expect(capped).toHaveLength(4);
    expect(capped[0]!.readAt).toBe('agora');
  });
});

describe('classTribNews', () => {
  const official = {
    id: 'it',
    title: 'Informe Técnico 2025.002',
    link: null,
    source: 'Portal da NF-e',
    category: 'technical-report' as const,
    documents: [],
    publishedAt: '2026-11-01',
    firstSeenAt: '2026-11-01T00:00:00.000Z',
  };
  const known: NewsFileDTO = { updatedAt: '2026-12-23T10:00:00.000Z', items: [official] };

  async function changedState() {
    await read(PAGE, DAY_1);
    return read(CHANGED_PAGE, DAY_2);
  }

  it('cada leitura com mudança vira uma publicação só, avisada uma vez', async () => {
    const candidates = classTribNews(await changedState(), DAY_2.getTime());
    expect(candidates).toHaveLength(1);
    const first = reconcileNews(known, candidates, DAY_2.toISOString());
    expect(newsFileSchema.safeParse(first).success).toBe(true);
    const item = first.items.find((i) => i.id.startsWith('cclasstrib|'))!;
    expect(item).toMatchObject({
      title:
        'Tabela cClassTrib do IBS/CBS em 23/12/2026: entrou 200099; saiu 410003; mudaram 5 códigos',
      link: CLASS_TRIB_PAGE_URL,
      publishedAt: null,
      taxReform: true,
    });
    expect(item.summary).toMatch(/^Entrou 200099: .* Leitura automática: vale a tabela oficial\.$/);
    expect(item.summary!.length).toBeLessThanOrEqual(400);
    expect(publicationEvents(known, first).events).toEqual([
      expect.objectContaining({
        type: 'OFFICIAL_PUBLICATION',
        payload: expect.objectContaining({ title: item.title, link: CLASS_TRIB_PAGE_URL }),
      }),
    ]);

    const hourLater = new Date(DAY_2.getTime() + HOUR).toISOString();
    const second = reconcileNews(first, candidates, hourLater);
    expect(second.items).toHaveLength(2);
    expect(publicationEvents(first, second).events).toEqual([]);
  });

  it('mudanças de dias diferentes são publicações diferentes, mesmo com o link igual', async () => {
    const state = await changedState();
    const next = { ...state.changes[0]!, readAt: '2026-12-24T11:00:00.000Z' };
    const both = classTribNews({ ...state, changes: [next, ...state.changes] }, DAY_2.getTime());
    expect(reconcileNews(known, both, DAY_2.toISOString()).items).toHaveLength(3);
  });

  it('para de oferecer uma mudança depois de sete dias', async () => {
    const state = await changedState();
    expect(classTribNews(state, DAY_2.getTime() + 6 * 24 * HOUR)).toHaveLength(1);
    expect(classTribNews(state, DAY_2.getTime() + 8 * 24 * HOUR)).toEqual([]);
  });
});
