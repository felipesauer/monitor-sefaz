import { describe, expect, it } from 'vitest';
import { TOOLS, groupIncidents, parseDoc, parseUf, type Tool } from '../src/index.js';
import {
  BPE_NEWS,
  INCIDENTS,
  MAINTENANCE,
  MONTHLY_REPORTS,
  NFSE,
  NFSE_MUNICIPALITIES,
  OUTAGE,
  STATUS,
  SUNDAY_8AM,
  WEDNESDAY_1PM,
  fakeData,
} from './helpers.js';

const BPE = { news: async () => BPE_NEWS };

function tool(name: string): Tool {
  const found = TOOLS.find((t) => t.name === name);
  if (!found) throw new Error(`sem ${name}`);
  return found;
}

async function call(
  name: string,
  args: Record<string, unknown> = {},
  now = WEDNESDAY_1PM,
  data: Parameters<typeof fakeData>[0] = {}
) {
  const result = await tool(name).run(args, { data: fakeData(data), now: () => now });
  return { ...result, text: result.content[0]?.text ?? '' };
}

describe('parseUf e parseDoc', () => {
  it('aceitam sigla, nome e as formas com hífen', () => {
    expect(parseUf('mt')).toBe('MT');
    expect(parseUf('SEFAZ-SP')).toBe('SP');
    expect(parseUf('São Paulo')).toBe('SP');
    expect(parseUf('Para')).toBe('PA');
    expect(parseUf('XX')).toBeNull();
    expect(parseDoc('NF-e')).toBe('NFe');
    expect(parseDoc('mdfe')).toBe('MDFe');
    expect(parseDoc('NFS-e')).toBeNull();
  });
});

describe('get_sefaz_status', () => {
  it('lista os documentos de uma UF, com o motivo de quem está fora', async () => {
    const r = await call('get_sefaz_status', { uf: 'MT' });
    expect(r.text).toContain('SEFAZ-MT (Mato Grosso), leitura de 16/12/2026, 12:58 (Brasília):');
    expect(r.text).toContain('- NF-e: Operacional (autorizador MT)');
    expect(r.text).toContain(
      '- CT-e: Indisponível (autorizador MT, cStat 108: Serviço paralisado momentaneamente)'
    );
    expect(r.text).toContain('2 de 3 no ar.');
    expect(r.text).toContain('https://monitor.example/sefaz-mt/');
    // Ordem dos documentos do site: NF-e antes de CT-e antes de MDF-e.
    expect(r.text.indexOf('NF-e')).toBeLessThan(r.text.indexOf('CT-e'));
    expect(r.structuredContent).toMatchObject({ uf: 'MT', total: 3, up: 2 });
  });

  it('sem UF, mostra só o que está fora do normal no Brasil', async () => {
    const r = await call('get_sefaz_status');
    expect(r.text).toContain(
      'Brasil, leitura de 16/12/2026, 12:58 (Brasília): 4 de 5 serviços no ar.'
    );
    expect(r.text).toContain('- SEFAZ-AC: NF-e Contingência');
    expect(r.text).toContain('- SEFAZ-MT: CT-e Indisponível');
    expect(r.text).not.toContain('SEFAZ-SP');
  });

  it('filtra por documento', async () => {
    const r = await call('get_sefaz_status', { document: 'NF-e' });
    expect(r.text).toContain('NF-e no Brasil');
    expect(r.text).not.toContain('CT-e');
  });

  it('explica quando o monitor não lê um documento na UF', async () => {
    const r = await call('get_sefaz_status', { uf: 'SP', document: 'BPe' });
    expect(r.text).toContain('Sem leitura de BP-e em SP agora');
  });

  it('avisa da manutenção do SVRS no domingo de manhã', async () => {
    const r = await call('get_sefaz_status', { uf: 'AC' }, SUNDAY_8AM);
    expect(r.text).toContain('janela de manutenção programada do SVRS');
  });

  it('avisa quando a leitura está velha', async () => {
    const r = await call('get_sefaz_status', { uf: 'SP' }, WEDNESDAY_1PM + 60 * 60_000);
    expect(r.text).toContain('a coleta pode estar atrasada');
  });

  it('devolve erro de argumento para UF desconhecida', async () => {
    await expect(call('get_sefaz_status', { uf: 'XX' })).rejects.toThrow('UF desconhecida');
  });
});

describe('list_sefaz_incidents', () => {
  it('junta as UFs que caíram juntas no mesmo autorizador', () => {
    const groups = groupIncidents(INCIDENTS.runs);
    const svrs = groups.find((g) => g.authorizer === 'SVRS');
    expect(svrs?.ufs).toEqual(['AC', 'AL']);
  });

  it('lista as dos últimos 7 dias, da mais recente para a mais antiga', async () => {
    const r = await call('list_sefaz_incidents');
    expect(r.text).toContain('Quedas e instabilidades nos últimos 7 dias: 2 ocorrências');
    expect(r.text).toContain(
      '- CT-e Indisponível no MT: desde 16/12/2026, 12:00, em andamento há 1 h'
    );
    expect(r.text).toContain(
      '- NF-e Indisponível no SVRS (AC, AL): de 15/12/2026, 10:05 a 15/12/2026, 10:40 (35 min)'
    );
    expect(r.text.indexOf('CT-e')).toBeLessThan(r.text.indexOf('NF-e'));
    expect(r.text).not.toContain('SP');
  });

  it('olha mais para trás com days e filtra por UF', async () => {
    const r = await call('list_sefaz_incidents', { uf: 'SP', days: 90 });
    expect(r.text).toContain('NF-e Instável no SP:');
  });

  it('mostra só as em andamento', async () => {
    const r = await call('list_sefaz_incidents', { ongoingOnly: true });
    expect(r.text).toContain('Em andamento: 1 ocorrência,');
    expect(r.text).not.toContain('SVRS');
  });

  it('diz "sem leitura desde" quando ninguém viu a volta', async () => {
    const run = { authorizer: 'SVRS', state: 'DOWN' as const, start: '2026-12-15T12:00:00.000Z' };
    const lastReadAt = '2026-12-15T12:20:00.000Z';
    const incidents = async () => ({
      ...INCIDENTS,
      runs: [
        // Mais de 24 h sem leitura: o arquivo encerra o trecho na última.
        { ...run, id: 'NFe:AC', end: lastReadAt, lastReadAt },
        // A volta que foi vista continua igual, sem se juntar à de cima.
        { ...run, id: 'NFe:AL', end: lastReadAt },
        // Menos de 24 h: o trecho segue aberto, mas não dá para dizer "em andamento".
        {
          id: 'CTe:MT',
          authorizer: 'MT',
          state: 'DOWN' as const,
          start: '2026-12-15T17:00:00.000Z',
          end: null,
          lastReadAt: '2026-12-15T18:10:00.000Z',
        },
      ],
    });
    const r = await call('list_sefaz_incidents', {}, WEDNESDAY_1PM, { incidents });
    expect(r.text).toContain(
      '- NF-e Indisponível no SVRS (AC): desde 15/12/2026, 09:00, sem leitura desde 09:20 (20 min até ali)'
    );
    expect(r.text).toContain(
      '- NF-e Indisponível no SVRS (AL): de 15/12/2026, 09:00 a 15/12/2026, 09:20 (20 min)'
    );
    expect(r.text).toContain(
      '- CT-e Indisponível no MT: desde 15/12/2026, 14:00, sem leitura desde 15:10 (1 h 10 min até ali)'
    );
    expect(r.text).not.toContain('em andamento');
    expect(r.structuredContent?.incidents).toEqual([
      expect.objectContaining({ ufs: ['MT'], end: null, lastReadAt: '2026-12-15T18:10:00.000Z' }),
      expect.objectContaining({ ufs: ['AC'], end: lastReadAt, lastReadAt }),
      expect.not.objectContaining({ lastReadAt: expect.anything() }),
    ]);

    const open = await call('list_sefaz_incidents', { ongoingOnly: true }, WEDNESDAY_1PM, {
      incidents,
    });
    expect(open.text).toContain('Em andamento: 1 ocorrência,');
    expect(open.text).toContain('sem leitura desde 15:10');
  });

  it('"sem leitura desde" leva o dia quando não é o da queda, e nada de "0 min"', async () => {
    const at = (start: string, lastReadAt: string) =>
      call('list_sefaz_incidents', {}, WEDNESDAY_1PM, {
        incidents: async () => ({
          ...INCIDENTS,
          runs: [
            {
              id: 'CTe:MT',
              authorizer: 'MT',
              state: 'DOWN' as const,
              start,
              end: null,
              lastReadAt,
            },
          ],
        }),
      });
    // 23:50 de Brasília já é o dia seguinte em UTC.
    const overnight = await at('2026-12-16T02:50:00.000Z', '2026-12-16T03:10:00.000Z');
    expect(overnight.text).toContain(
      'desde 15/12/2026, 23:50, sem leitura desde 16/12/2026, 00:10 (20 min até ali)'
    );
    const once = await at('2026-12-16T12:00:00.000Z', '2026-12-16T12:00:00.000Z');
    expect(once.text).toMatch(/desde 16\/12\/2026, 09:00, sem leitura desde 09:00$/m);
  });

  it('diz quando não há nada', async () => {
    const r = await call('list_sefaz_incidents', { uf: 'RJ' });
    expect(r.text).toContain(
      'Nenhuma queda ou instabilidade registrada (SEFAZ-RJ) nos últimos 7 dias.'
    );
  });

  it('recusa days fora do intervalo', async () => {
    await expect(call('list_sefaz_incidents', { days: 400 })).rejects.toThrow('de 1 a 90');
  });
});

describe('list_sefaz_news', () => {
  it('traz as publicações com tipo, fonte e link', async () => {
    const r = await call('list_sefaz_news');
    expect(r.text).toContain(
      '- 2026-12-10 · Nota Técnica · Portal da NF-e: Nota Técnica 2026.002 (https://example.org/nt-2026-002)'
    );
    expect(r.text).toContain(
      '- sem data, vista em 2026-12-08 · Informe Técnico · Portal do CT-e: Informe sobre o CT-e'
    );
  });

  it('filtra por documento e limite', async () => {
    const r = await call('list_sefaz_news', { document: 'CTe', limit: 1 });
    expect(r.text).toContain('Informe sobre o CT-e');
    expect(r.text).not.toContain('2026.002');
  });

  it('na NFC-e, traz também as Notas Técnicas da NF-e, que valem para as duas', async () => {
    const r = await call('list_sefaz_news', { document: 'NFCe' });
    expect(r.text).toContain('Nota Técnica 2026.002');
    expect(r.text).not.toContain('Informe sobre o CT-e');
  });

  it('busca por palavra sem acento, no título e no que a NT muda', async () => {
    const r = await call('list_sefaz_news', { query: 'CONFIRMACAO embarque' }, WEDNESDAY_1PM, BPE);
    expect(r.text).toContain('1 publicações');
    expect(r.text).toContain('homologação: 02/2027, produção: 03/2027');
    expect(r.text).toContain('Criação do evento de confirmação do embarque');
  });

  it('filtra por reforma tributária e por período', async () => {
    const reform = await call('list_sefaz_news', { taxReform: true }, WEDNESDAY_1PM, BPE);
    expect(reform.structuredContent).toMatchObject({ total: 4 });
    const recent = await call('list_sefaz_news', { days: 7 }, WEDNESDAY_1PM, BPE);
    expect(recent.text).toContain('Aviso de parada');
    expect(recent.text).not.toContain('2026.004');
  });

  it('põe o texto do portal numa linha só, sem caracteres de controle', async () => {
    const r = await call('list_sefaz_news', { query: 'parada' }, WEDNESDAY_1PM, BPE);
    expect(r.text).toContain('  Linha um linha dois');
  });

  it('não aceita categoria herdada do objeto', async () => {
    await expect(call('list_sefaz_news', { category: 'constructor' })).rejects.toThrow(
      '"category" precisa ser um de'
    );
  });
});

describe('list_sefaz_changes', () => {
  const changes = (args: Record<string, unknown>) =>
    call('list_sefaz_changes', args, WEDNESDAY_1PM, BPE);

  it('separa o que tem data no período, o sem data e o que entrou há pouco', async () => {
    const r = await changes({ days: 60 });
    expect(r.structuredContent).toMatchObject({
      until: '2027-02-14',
      // A homologação em 02/2027 cai no período, mesmo com a produção só em março.
      inPeriod: [{ note: '2026.006', production: '03/2027' }],
      undated: [{ note: '2026.002' }],
      recent: [{ note: '2026.004', version: '1.02', production: '14/12/2026' }],
    });
    expect(r.text).toContain('Mexe em: evento, validação, imposto ou valor');
    expect(r.text).toContain('Eventos: 110130 Confirmação do Embarque');
  });

  it('sem nada no período, diz isso e mostra a próxima data', async () => {
    const r = await changes({ days: 10 });
    expect(r.text).toContain('Nenhuma data marcada até 26/12/2026 (10 dias)');
    expect(r.structuredContent).toMatchObject({ inPeriod: [], later: [{ note: '2026.006' }] });
  });

  it('filtra pelo que a mudança mexe', async () => {
    const r = await changes({ days: 60, impact: 'event' });
    expect(r.text).toContain('2026.006');
    expect(r.text).not.toContain('2026.004');
  });

  it('mostra uma NT inteira, com as rejeições mais novas primeiro', async () => {
    const r = await changes({ note: '2026_006' });
    expect(r.text).toContain('Rejeições citadas: 1088 Já existe confirmação; 249 UF diverge');
    expect((await changes({ note: 'NT 2026.006' })).text).toContain('Rejeições citadas');
    await expect(changes({ note: '2020.001' })).rejects.toThrow('As que têm: 2026.006');
  });

  it('mostra a emissão obrigatória pela data do ato mais novo', async () => {
    const act = (title: string, publishedAt: string, date: string) => ({
      ...BPE_NEWS.items[0]!,
      title,
      publishedAt,
      category: 'legislation',
      deadlines: [{ what: 'aéreo de passageiros', date }],
    });
    const items = [
      ...BPE_NEWS.items,
      act('Ato Conjunto nº 4', '2026-07-30', '2026-12-01'),
      act('Ato Conjunto nº 7', '2026-11-11', '2027-03-01'),
    ];
    const r = await call('list_sefaz_changes', {}, WEDNESDAY_1PM, {
      news: async () => ({ ...BPE_NEWS, items }),
    });
    expect(r.text).toContain('- aéreo de passageiros: a partir de 01/03/2027. Ato Conjunto nº 7');
    expect(r.text).not.toContain('01/12/2026');
  });

  describe('com os outros documentos', () => {
    const nfe = {
      ...BPE_NEWS.items[0]!,
      title: 'Nota Técnica 2026.008 v1.02',
      category: 'technical-note',
      documents: ['NFe'],
      note: undefined,
      publishedAt: '2026-11-01',
      rollout: [
        { version: '1.00', scope: 'Regra antiga', homologation: null, production: '05/10/2025' },
        { version: '1.00', scope: 'NB01-30', homologation: '01/02/2027', production: '01/03/2027' },
        { version: '1.02', scope: null, homologation: null, production: '10/01/2027' },
      ],
    };
    const notice = {
      ...BPE_NEWS.items[0]!,
      title: 'AVISO: Alteração em datas',
      category: 'news',
      documents: ['NFe'],
      note: undefined,
      rollout: undefined,
      link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022',
      source: 'Portal DF-e do SVRS',
      publishedAt: '2026-11-12',
      dateNotice: [{ document: 'NFe', number: '2026.008' }],
    };
    const ask = (name: string, args: Record<string, unknown>) =>
      call(name, args, WEDNESDAY_1PM, {
        news: async () => ({ ...BPE_NEWS, items: [...BPE_NEWS.items, nfe, notice] }),
      });

    it('traz as datas de todos, filtra por documento e avisa do adiamento posterior', async () => {
      const all = await ask('list_sefaz_changes', { days: 60 });
      expect(all.structuredContent).toMatchObject({
        inPeriod: [{ note: '2026.008', document: 'NFe' }, { note: '2026.006' }],
      });
      const one = await ask('list_sefaz_changes', { days: 60, document: 'NFCe' });
      expect(one.structuredContent).toMatchObject({
        inPeriod: [{ note: '2026.008', laterNotice: { publishedAt: '2026-11-12' } }],
        obligations: [],
      });
      expect(one.text).not.toContain('2026.006');
      expect(one.text).toContain('Também na NT: v1.00 NB01-30');
      expect(one.text).not.toContain('Regra antiga');
      expect(one.text).toContain('Aviso posterior do portal sobre as datas desta NT (2026-11-12)');
      expect(one.text).toContain('/agenda/');
    });

    it('a linha do tempo de outro documento traz as datas e o aviso junto', async () => {
      const r = await ask('get_sefaz_timeline', { document: 'NFe', note: '2026.008' });
      expect(r.text).toContain('produção: 10/01/2027, pela tabela da NT 2026.008 v1.02');
      expect(r.text).toContain('Aviso posterior do portal sobre as datas desta NT');
      expect(r.text).toContain('aviso do portal');
      expect(r.structuredContent).toMatchObject({ total: 2 });
    });
  });

  it('sem nenhum prazo lido, não afirma que não há mudança', async () => {
    const r = await call('list_sefaz_changes');
    expect(r.text).toContain('não dá para afirmar que não há mudança prevista');
  });
});

describe('get_sefaz_timeline', () => {
  const base = BPE_NEWS.items[0]!;
  const timeline = (args: Record<string, unknown>, extra: Partial<typeof base>[] = []) =>
    call('get_sefaz_timeline', args, WEDNESDAY_1PM, {
      news: async () => ({
        ...BPE_NEWS,
        items: [...BPE_NEWS.items, ...extra.map((e) => ({ ...base, summary: undefined, ...e }))],
      }),
    });
  const topicsOf = (r: Awaited<ReturnType<typeof timeline>>) =>
    (
      r.structuredContent as { topics: { note: string | null; items: { title: string }[] }[] }
    ).topics.map((t) => [t.note, t.items.map((i) => i.title)]);

  it('agrupa pela NT do título, em ordem de data, e quem cita duas entra nas duas', async () => {
    const both = 'Implantada NT 2026.004 1.02 e 2026.006_SN 1.01 em HMLE';
    const r = await timeline({}, [{ title: both, publishedAt: '2026-12-04' }]);
    expect(topicsOf(r)).toEqual([
      ['2026.006', [both, 'Nota Técnica BP-e 2026.006 v1.00']],
      ['2026.004', ['Nota Técnica BP-e 2026.004 v1.01', 'Nota Técnica BP-e 2026.004_v1.02', both]],
      [null, ['Aviso de parada']],
    ]);
    // A 2026.002, de agosto, fica fora dos 90 dias, e a resposta avisa.
    expect(r.text).toContain('E mais 1 antes disso; aumente "days".');
  });

  it('diz de onde vem cada data, sem afirmar o que está em vigor', async () => {
    const r = await timeline({}, [
      {
        title: 'Ato Conjunto nº 7',
        category: 'legislation',
        source: 'Receita Federal e CGIBS',
        publishedAt: '2026-11-11',
        deadlines: [{ what: 'aéreo de passageiros', date: '2027-03-01' }],
      },
    ]);
    expect(r.text).toContain('produção: 14/12/2026, pela tabela da NT 2026.004 v1.02');
    expect(r.text).toContain('produção: 16/11/2026, pela tabela da NT 2026.004 v1.01');
    expect(r.text).toContain('- 2026-11-11 · ato · Receita Federal e CGIBS: Ato Conjunto nº 7');
    expect(r.text).toContain('aéreo de passageiros: 01/03/2027, por este ato');
    expect(r.text).toContain('Esta lista não diz o que está em vigor');
  });

  it('por NT, traz também o aviso que só a cita no corpo', async () => {
    const r = await timeline({ note: 'NT 2026_004' }, [
      { title: 'AVISO: datas alteradas', summary: 'BPe_2026_004_v1.01 e NFe 2026.008' },
    ]);
    expect(topicsOf(r)).toEqual([
      ['2026.004', ['Nota Técnica BP-e 2026.004 v1.01', 'Nota Técnica BP-e 2026.004_v1.02']],
      [null, ['AVISO: datas alteradas']],
    ]);
    await expect(timeline({ note: 'abc' })).rejects.toThrow('como "2026.004"');
  });

  it('por termo, traz a notícia da reforma sem documento, mas não a NT de outro documento', async () => {
    const r = await timeline({ query: 'ADIAMENTO' }, [
      {
        title: 'Acordo para adiamento da Reforma',
        source: 'Comitê Gestor do IBS',
        documents: [],
        taxReform: true,
        publishedAt: null,
        firstSeenAt: '2026-12-15T12:00:00.000Z',
      },
      { title: 'Adiamento na NT 2026.004', documents: ['CTe'], taxReform: true },
    ]);
    expect(topicsOf(r)).toEqual([[null, ['Acordo para adiamento da Reforma']]]);
    expect(r.text).toContain('- sem data, vista em 2026-12-15 · notícia · Comitê Gestor do IBS');
  });

  it('cita pelo nome as NTs sem a tabela de datas, até oito', async () => {
    const unread = (title: string) => ({
      title,
      category: 'technical-note' as const,
      rollout: [],
      publishedAt: '2026-12-10',
    });
    const note = (n: number) => unread(`Nota Técnica BP-e 2026.1${n} v1.00`);
    expect((await timeline({})).text).not.toContain('Sem a tabela de datas');
    expect((await timeline({}, [note(10), note(11), note(11)])).text).toContain(
      'Sem a tabela de datas lida: NT 2026.110 v1.00, NT 2026.111 v1.00. Veja no link de cada uma.'
    );
    const many = await timeline({}, [10, 11, 12, 13, 14, 15, 16, 17, 18].map(note));
    expect(many.text).toContain('NT 2026.117 v1.00 e mais 1. Veja');
    expect((await timeline({}, [unread('Leiaute do BP-e')])).text).toContain('"Leiaute do BP-e"');
  });

  it('fora do BP-e, não conta como falta a versão que já foi trocada', async () => {
    const unread = (title: string) => ({
      title,
      documents: ['CTe'],
      category: 'technical-note' as const,
      rollout: undefined,
      publishedAt: '2026-12-10',
    });
    const r = await timeline({ document: 'CTe' }, [
      unread('Nota Técnica CT-e 2026.004 v1.01'),
      unread('Nota Técnica CT-e 2026.004 v1.02'),
    ]);
    expect(r.structuredContent).toMatchObject({ notesWithoutDates: ['NT 2026.004 v1.02'] });
  });

  it('por NT e sem o documento, procura em todos e diz de qual é cada uma', async () => {
    const cte = { title: 'Nota Técnica 2026.004 v1.00', documents: ['CTe'] };
    const nfe = { title: 'Nota Técnica 2025.002-RTC v1.30', documents: ['NFe', 'NFCe'] };
    const extra = [cte, nfe].map((n) => ({ ...n, publishedAt: '2026-12-10' }));
    const both = await timeline({ note: '2026.004' }, extra);
    expect(both.text).toContain('Todos os documentos, NT 2026.004: 3 publicações');
    expect(both.text).toContain('· CT-e · ');
    expect(both.text).toContain('· BP-e · ');
    const rtc = await timeline({ note: 'NT 2025.002-RTC' }, extra);
    expect(topicsOf(rtc)).toEqual([['2025.002', [nfe.title]]]);
    // Com o documento, segue só nele.
    expect((await timeline({ note: '2026.004', document: 'CTe' }, extra)).text).toContain(
      'CT-e, NT 2026.004: 1 publicação'
    );
  });

  it('traz no máximo as 60 mais recentes e diz que há mais', async () => {
    const extra = Array.from({ length: 80 }, (_, i) => ({
      title: `Aviso ${i}`,
      publishedAt: i < 40 ? '2026-12-01' : '2026-12-12',
    }));
    const r = await timeline({ query: 'aviso' }, extra);
    expect(r.structuredContent).toMatchObject({ shown: 60 });
    expect(r.text).toContain('Só as 60 mais recentes estão aqui.');
    expect(r.text).toContain('Aviso 79');
    expect(r.text).not.toContain('Aviso 39 ');
  });

  it('sem nada, diz que é nas fontes lidas', async () => {
    const r = await timeline({ document: 'NFCom' });
    expect(r.text).toContain('nenhuma publicação nos últimos 90 dias, nas fontes que o monitor lê');
  });
});

describe('o que o monitor não lê', () => {
  it('não diz "nenhuma queda" de um serviço sem leitura', async () => {
    const r = await call('list_sefaz_incidents', { document: 'BPe', uf: 'SP' });
    expect(r.text).toContain('não dá para afirmar que não houve queda');
    expect(r.text).not.toContain('Nenhuma queda');
    expect(r.structuredContent).toMatchObject({ unread: [{ document: 'BPe', ufs: ['SP'] }] });
  });

  it('diz desde quando o registro cobre, no lugar dos dias pedidos', async () => {
    const r = await call('list_sefaz_incidents', { document: 'NFe', uf: 'SP', days: 90 });
    expect(r.text).toContain(
      'desde 30/09/2026, 21:00 (o registro começa aí; foram pedidos 90 dias)'
    );
  });

  it('avisa do serviço que passou a ser lido depois do começo do registro', async () => {
    const r = await call('list_sefaz_incidents', { document: 'NFe', uf: 'SP' }, WEDNESDAY_1PM, {
      incidents: async () => ({
        ...INCIDENTS,
        readSince: { 'NFe:SP': '2026-12-15T15:00:00.000Z' },
      }),
    });
    expect(r.text).toContain('Lidos há menos tempo: NF-e em SP desde 15/12/2026, 12:00');
  });

  it('lista os estados sem leitura no status do Brasil', async () => {
    const r = await call('get_sefaz_status', { document: 'MDFe' });
    expect(r.text).toContain('Todos os serviços lidos estão operacionais.');
    expect(r.text).toMatch(/Sem leitura agora .*MDF-e em AC, AL/);
  });
});

describe('get_sefaz_status e as paradas do SVRS', () => {
  const sunday = { ...MAINTENANCE.window!, readAt: '2026-12-20T10:30:00.000Z' };

  it('não fala em manutenção no domingo que o portal desmentiu', async () => {
    const r = await call('get_sefaz_status', { uf: 'AC' }, SUNDAY_8AM, {
      maintenance: async () => ({ ...MAINTENANCE, window: sunday }),
    });
    expect(r.text).not.toContain('manutenção programada');
    expect(r.structuredContent).toMatchObject({ svrsMaintenanceNow: false });
  });

  it('fora da janela, liga a queda à parada anunciada para agora', async () => {
    const now: typeof OUTAGE = {
      ...OUTAGE,
      date: '2026-12-16',
      start: '2026-12-16T15:00:00.000Z',
      end: '2026-12-16T18:00:00.000Z',
    };
    const maintenance = async () => ({ ...MAINTENANCE, outages: [now] });
    const hit = await call('get_sefaz_status', { uf: 'AC' }, WEDNESDAY_1PM, { maintenance });
    expect(hit.text).toContain(
      'O portal do SVRS anunciou uma parada para agora (quarta-feira, 16/12/2026, das 12:00 às 15:00): Parada programada.'
    );
    const other = async () => ({ ...MAINTENANCE, outages: [{ ...now, documents: ['BPe'] }] });
    const miss = await call('get_sefaz_status', { uf: 'AC' }, WEDNESDAY_1PM, {
      maintenance: other,
    });
    expect(miss.text).not.toContain('anunciou uma parada');
  });
});

describe('get_svrs_maintenance', () => {
  it('diz a próxima janela, as UFs do SVRS e o link do calendário', async () => {
    const r = await call('get_svrs_maintenance');
    expect(r.text).toContain('Próxima janela: domingo, 20/12/2026, das 07:00 às 09:00.');
    expect(r.text).toContain('- NF-e: AC');
    expect(r.text).toContain('- MDF-e: MT');
    expect(r.text).toContain('https://monitor.example/data/manutencao-svrs.ics');
    expect(r.structuredContent).toMatchObject({ inWindow: false });
  });

  it('mostra os avisos de parada e diz o que não tem fonte', async () => {
    const r = await call('get_svrs_maintenance', {}, WEDNESDAY_1PM, BPE);
    expect(r.text).toContain('- 2026-12-15 · Portal do BP-e (SVRS): Aviso de parada');
    expect(r.text).toContain('BP-e de MG, MS, MT, PR e SP: confirme com a SEFAZ do estado');
    expect(r.structuredContent).toMatchObject({ notices: [{ title: 'Aviso de parada' }] });
  });

  it('sem conseguir ler os avisos, não diz que não há parada', async () => {
    const r = await call('get_svrs_maintenance', {}, WEDNESDAY_1PM, {
      news: () => Promise.reject(new Error('HTTP 503')),
    });
    expect(r.text).toContain('Não consegui ler os avisos agora');
    expect(r.text).not.toContain('Nenhum aviso');
    expect(r.structuredContent).toMatchObject({ stale: null, notices: null });
  });

  it('diz quando o portal do SVRS desmente a manutenção do domingo', async () => {
    const r = await call('get_svrs_maintenance');
    expect(r.text).toContain(
      'O portal do SVRS diz que não há manutenção prevista para esse domingo (lido em 16/12/2026, 12:30).'
    );
    expect(r.structuredContent).toMatchObject({ portal: { status: 'clear' }, outages: [] });
  });

  it('sem leitura recente do portal, vale a janela de sempre', async () => {
    for (const maintenance of [
      () => Promise.reject(new Error('HTTP 404')),
      async () => ({
        ...MAINTENANCE,
        window: { ...MAINTENANCE.window!, readAt: '2026-12-16T12:00:00.000Z' },
      }),
    ]) {
      const r = await call('get_svrs_maintenance', {}, WEDNESDAY_1PM, { maintenance });
      expect(r.text).toContain('Sem confirmação do portal do SVRS');
      expect(r.text).not.toContain('não há manutenção');
      expect(r.structuredContent).toMatchObject({ portal: { status: 'usual' } });
    }
  });

  it('mostra as paradas anunciadas com o que o aviso diz do horário', async () => {
    const r = await call('get_svrs_maintenance', {}, WEDNESDAY_1PM, {
      maintenance: async () => ({
        ...MAINTENANCE,
        outages: [
          { ...OUTAGE, date: '2027-01-10', start: null, end: null, link: null },
          OUTAGE,
          { ...OUTAGE, date: '2026-12-13', start: null, end: null },
        ],
      }),
    });
    expect(r.text).toContain(
      '- domingo, 20/12/2026, das 07:30 às 09:00 · NF-e, CT-e: Parada programada (https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos)'
    );
    expect(r.text).toContain('- domingo, 10/01/2027, sem horário claro no aviso');
    expect(r.text).not.toContain('13/12/2026');
    // A parada cai na janela: o quadro do portal não a desmente.
    expect(r.structuredContent).toMatchObject({ portal: { status: 'usual' } });
    expect(r.structuredContent?.outages).toHaveLength(2);
  });

  it('diz que agora é a janela no domingo de manhã', async () => {
    const r = await call('get_svrs_maintenance', {}, SUNDAY_8AM);
    expect(r.text).toContain('Agora é a janela');
  });
});

describe('com a coleta parada', () => {
  const LATER = WEDNESDAY_1PM + 3 * 86_400_000;
  const stale = (r: { structuredContent?: Record<string, unknown> }) => r.structuredContent?.stale;

  it('list_sefaz_incidents não diz "nenhuma queda" do que não leu', async () => {
    const r = await call('list_sefaz_incidents', { uf: 'SP', document: 'NFe', days: 1 }, LATER);
    expect(r.text).not.toContain('Nenhuma queda ou instabilidade registrada');
    expect(r.text).toContain(
      'Não dá para dizer se houve queda (NF-e na SEFAZ-SP) no último dia: o monitor não leu nada'
    );
    const week = await call('list_sefaz_incidents', { uf: 'SP', document: 'NFe' }, LATER);
    expect(week.text).toContain(
      'Nada registrado (NF-e na SEFAZ-SP) nos últimos 7 dias até a última leitura, de 16/12/2026, 12:58'
    );
    expect(r.text).toContain('Atenção: a última leitura é de 3 dias atrás');
    expect(r.text).toContain('não dá para dizer o que aconteceu depois dela');
    expect(stale(r)).toBe(true);
  });

  it('a queda em andamento só conta até a última leitura', async () => {
    const r = await call('list_sefaz_incidents', { ongoingOnly: true }, LATER);
    expect(r.text).toContain('sem fim registrado até a última leitura (58 min)');
    expect(r.text).not.toContain('em andamento há');
    const none = await call('list_sefaz_incidents', { uf: 'SP', ongoingOnly: true }, LATER);
    expect(none.text).toContain('Nenhuma ocorrência em andamento (SEFAZ-SP) na última leitura');
  });

  it('get_sefaz_uptime avisa no período que chega até hoje, e não no mês fechado', async () => {
    const days = await call('get_sefaz_uptime', { days: 7 }, LATER);
    expect(days.text).toContain('Atenção: a última leitura é de 3 dias atrás');
    expect(stale(days)).toBe(true);
    const closed = await call('get_sefaz_uptime', { month: '2026-11' }, LATER);
    expect(closed.structuredContent).toMatchObject({ source: 'monthly-reports', stale: false });
    expect(closed.text).not.toContain('Atenção');
    expect(MONTHLY_REPORTS[0]?.month).toBe('2026-11');
  });

  it('as ferramentas de publicações avisam depois de 3 horas', async () => {
    const calls: [string, Record<string, unknown>][] = [
      ['list_sefaz_news', {}],
      ['list_sefaz_changes', {}],
      ['list_sefaz_changes', { note: '2026.006' }],
      ['get_sefaz_timeline', {}],
      ['get_svrs_maintenance', {}],
    ];
    for (const [name, args] of calls) {
      const late = await call(name, args, LATER, BPE);
      expect(late.text, name).toContain('Atenção: as publicações foram lidas há 3 dias');
      expect(stale(late), name).toBe(true);
      // O feed é atualizado de hora em hora: 1 h e pouco é o normal.
      const fresh = await call(name, args, WEDNESDAY_1PM, BPE);
      expect(fresh.text, name).not.toContain('Atenção');
      expect(stale(fresh), name).toBe(false);
    }
  });

  it('data que não dá para ler também ganha aviso', async () => {
    const r = await call('list_sefaz_incidents', { uf: 'SP' }, WEDNESDAY_1PM, {
      incidents: async () => ({ ...INCIDENTS, updatedAt: 'x' }),
    });
    expect(r.text).toContain('Atenção: a última leitura veio sem data');
    expect(r.text).not.toContain('Nenhuma queda ou instabilidade registrada');
  });
});

describe('get_nfse_status', () => {
  it('diz o estado da Sefin e do ADN, e as quedas da semana', async () => {
    const r = await call('get_nfse_status');
    expect(r.text.split('\n').slice(0, 8)).toEqual([
      'NFS-e Nacional, leitura de 16/12/2026, 12:58 (Brasília):',
      '- Sefin Nacional: No ar desde 15/12/2026, 09:30. Disponibilidade: 99,82% em 24 h, 100,00% em 7 dias',
      '- ADN (Ambiente de Dados Nacional): Fora do ar desde 16/12/2026, 12:30 (HTTP 503). Disponibilidade: 98,00% em 24 h',
      'Produção restrita (ambiente de testes):',
      '- Sefin Nacional: Lenta',
      'Quedas em produção nos últimos 7 dias:',
      '- ADN (Ambiente de Dados Nacional): de 16/12/2026, 12:30 sem fim registrado até a última leitura: HTTP 503',
      '- Sefin Nacional: de 15/12/2026, 09:00 até 15/12/2026, 09:30 (30 min)',
    ]);
    expect(r.text).toContain('https://monitor.example/nfse-nacional/');
    expect(r.text).not.toContain('Atenção');
    expect(r.structuredContent).toMatchObject({
      stale: false,
      services: [
        { id: 'sefin', status: 'online', up: true },
        { id: 'adn', status: 'offline', up: false },
        { id: 'sefin-restrita', status: 'slow', up: true },
      ],
    });
  });

  it('medição sem leitura não é queda', async () => {
    const services = NFSE.services.map((s) => (s.id === 'adn' ? { ...s, unread: true } : s));
    const r = await call('get_nfse_status', {}, WEDNESDAY_1PM, {
      nfse: async () => ({ ...NFSE, services, incidents: [] }),
    });
    expect(r.text).toContain('- ADN (Ambiente de Dados Nacional): Sem leitura');
    expect(r.text).not.toContain('Fora do ar');
    expect(r.text).toContain('Nenhuma queda registrada em produção nos últimos 7 dias.');
    const [, adn] = (r.structuredContent as { services: unknown[] }).services;
    expect(adn).toMatchObject({ id: 'adn', status: null, up: null, since: null, detail: null });
  });

  it('avisa quando a leitura é velha', async () => {
    const r = await call('get_nfse_status', {}, SUNDAY_8AM);
    expect(r.text).toContain('Atenção: a última leitura é de 3 dias');
    expect(r.structuredContent).toMatchObject({ stale: true });
  });

  it('as outras ferramentas mandam a NFS-e para cá', async () => {
    for (const document of ['NFS-e', 'nfse']) {
      await expect(call('get_sefaz_status', { document })).rejects.toThrow('get_nfse_status');
    }
    await expect(call('get_sefaz_status', { document: 'XPTO' })).rejects.toThrow(
      'Documento desconhecido: "XPTO"'
    );
  });
});

describe('serviço sem dados', () => {
  const NO_DATA = {
    status: async () => ({
      ...STATUS,
      services: STATUS.services.map((s) =>
        s.id === 'NFe:SP' ? { ...s, state: 'ERROR' as const, cStat: null } : s
      ),
    }),
  };

  it('não conta como fora do ar na UF', async () => {
    const r = await call('get_sefaz_status', { uf: 'SP' }, WEDNESDAY_1PM, NO_DATA);
    expect(r.text).toContain('- NF-e: Sem dados');
    expect(r.text).not.toContain('0 de 1');
    expect(r.text).toContain('Sem dados de NF-e: não dá para dizer se está no ar.');
    expect(r.structuredContent).toMatchObject({
      total: 0,
      up: 0,
      noData: 1,
      services: [{ id: 'NFe:SP', state: 'ERROR', up: null }],
    });
  });

  it('no Brasil, sai da conta e da lista de fora do normal', async () => {
    const r = await call('get_sefaz_status', {}, WEDNESDAY_1PM, NO_DATA);
    expect(r.text).toContain('3 de 4 serviços no ar.');
    expect(r.text).toContain('Sem dados (não dá para dizer se estão no ar): NF-e em SP.');
    expect(r.text).not.toContain('- SEFAZ-SP');
  });

  it('sem nenhum serviço lido, não diz que todos estão operacionais', async () => {
    const r = await call('get_sefaz_status', { document: 'BPe' });
    expect(r.text).not.toContain('Todos os serviços lidos');
    expect(r.text).toContain('nenhum serviço com leitura');
  });
});

describe('list_sefaz_news com days nulo', () => {
  it('vale como sem o parâmetro, e não como 30 dias', async () => {
    const all = await call('list_sefaz_news', {}, WEDNESDAY_1PM, BPE);
    const nulls = await call('list_sefaz_news', { days: null }, WEDNESDAY_1PM, BPE);
    expect(nulls.structuredContent).toEqual(all.structuredContent);
    expect(nulls.structuredContent).toMatchObject({ total: 5 });
  });
});

describe('find_nfse_municipality', () => {
  it('traz todos os homônimos, sem depender de acento ou maiúsculas', async () => {
    const r = await call('find_nfse_municipality', { name: 'BOM JESUS' });
    expect(r.structuredContent?.matches).toEqual([
      expect.objectContaining({
        name: 'Bom Jesus',
        uf: 'PI',
        status: 'issuer',
        adhered: true,
        operating: true,
        operatingSince: '2026-12-01',
        issuerEnabled: true,
      }),
      expect.objectContaining({
        name: 'Bom Jesus',
        uf: 'RN',
        status: 'active',
        adhered: true,
        operating: true,
        operatingSince: null,
        issuerEnabled: false,
      }),
    ]);
    expect(r.text).toContain('Sim, desde 01/12/2026');
    expect(r.text).toContain('a lista não diz desde quando');
    expect(r.text).toContain('14/12/2026');
    expect(r.structuredContent).toMatchObject({
      listDate: NFSE_MUNICIPALITIES.listDate,
      checkedAt: NFSE_MUNICIPALITIES.checkedAt,
      stale: false,
    });
  });

  it('filtra por UF e aceita o nome do estado', async () => {
    const r = await call('find_nfse_municipality', { name: 'sao paulo', uf: 'São Paulo' });
    expect(r.structuredContent?.matches).toEqual([
      expect.objectContaining({ name: 'São Paulo', uf: 'SP', operating: true }),
    ]);
    const homonym = await call('find_nfse_municipality', { name: 'bom jesus', uf: 'RN' });
    expect(homonym.structuredContent?.matches).toEqual([expect.objectContaining({ uf: 'RN' })]);
  });

  it('não confunde início previsto com operação nem emissor habilitado', async () => {
    const future = await call('find_nfse_municipality', { name: 'municipio futuro' });
    expect(future.structuredContent?.matches).toEqual([
      expect.objectContaining({
        status: 'issuer',
        operating: false,
        operatingSince: null,
        agreementDate: '2026-12-20',
        issuerEnabled: true,
      }),
    ]);
    expect(future.text).toContain('Início previsto para 20/12/2026');
    const inactive = await call('find_nfse_municipality', { name: 'municipio inativo' });
    expect(inactive.structuredContent?.matches).toEqual([
      expect.objectContaining({
        status: 'inactive',
        operating: false,
        operatingSince: null,
        issuerEnabled: false,
      }),
    ]);
    expect(inactive.text).toContain('estava previsto');
    const punctuation = await call('find_nfse_municipality', { name: 'OLHO D AGUA' });
    expect(punctuation.structuredContent?.matches).toEqual([
      expect.objectContaining({ name: 'Olho-d’Água', operating: false, agreementDate: null }),
    ]);
  });

  it('usa a data de Brasília para o começo do convênio', async () => {
    const args = { name: 'municipio futuro', uf: 'SP' };
    const before = await call('find_nfse_municipality', args, Date.parse('2026-12-20T02:59:59Z'));
    const at = await call('find_nfse_municipality', args, Date.parse('2026-12-20T03:00:00Z'));
    expect(before.structuredContent?.matches).toEqual([
      expect.objectContaining({ operating: false }),
    ]);
    expect(at.structuredContent?.matches).toEqual([
      expect.objectContaining({ operating: true, operatingSince: '2026-12-20' }),
    ]);
  });

  it('nome ausente não vira afirmação sobre adesão e preserva a data da lista', async () => {
    const r = await call('find_nfse_municipality', { name: 'Não existe', uf: 'MG' });
    expect(r.text).toContain('Nenhum município');
    expect(r.text).toContain('não comprova');
    expect(r.structuredContent).toMatchObject({ matches: [], listDate: '2026-12-14' });
  });

  it('avisa quando o monitor não confere a lista há mais de 21 dias', async () => {
    const r = await call(
      'find_nfse_municipality',
      { name: 'Bom Jesus' },
      Date.parse('2027-01-07T00:00:00Z')
    );
    expect(r.structuredContent).toMatchObject({ stale: true });
    expect(r.text).toContain('Atenção');
  });

  it('recusa nome vazio e UF inválida antes de ler os dados', async () => {
    const data = {
      nfseMunicipalities: async () => {
        throw new Error('não deve ler');
      },
    };
    await expect(
      call('find_nfse_municipality', { name: '  ' }, WEDNESDAY_1PM, data)
    ).rejects.toThrow('nome do município');
    await expect(
      call('find_nfse_municipality', { name: 'Bom Jesus', uf: 'ZZ' }, WEDNESDAY_1PM, data)
    ).rejects.toThrow('UF desconhecida');
  });
});
