import { describe, expect, it } from 'vitest';
import { TOOLS, groupIncidents, parseDoc, parseUf, type Tool } from '../src/index.js';
import { BPE_NEWS, INCIDENTS, SUNDAY_8AM, WEDNESDAY_1PM, fakeData } from './helpers.js';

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
    expect(r.text).toContain('Quedas e instabilidades nos últimos 7 dias: 2 ocorrência(s)');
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
    expect(r.text).toContain('Em andamento: 1 ocorrência(s)');
    expect(r.text).not.toContain('SVRS');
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

  it('sem nenhum prazo lido, não afirma que não há mudança', async () => {
    const r = await call('list_sefaz_changes');
    expect(r.text).toContain('não dá para afirmar que não há mudança prevista');
  });
});

describe('get_sefaz_situation', () => {
  const situation = (args: Record<string, unknown>, items = BPE_NEWS.items) =>
    call('get_sefaz_situation', args, WEDNESDAY_1PM, {
      news: async () => ({ ...BPE_NEWS, items }),
    });

  it('separa o que está em produção, em homologação e previsto na data pedida', async () => {
    const r = await situation({ date: '2027-02-15' });
    expect(r.structuredContent).toMatchObject({
      document: 'BPe',
      date: '2027-02-15',
      // 14/12/2026 já passou; 02/2027 só conta quando fevereiro acaba.
      production: [{ note: '2026.004', version: '1.02' }],
      // "Implantada" em homologação, sem data de produção: fica na homologação.
      homologation: [{ note: '2026.002' }],
      planned: [{ note: '2026.006' }],
      undated: [],
    });
    const march = await situation({ date: '2027-03-02' });
    expect(march.structuredContent).toMatchObject({
      homologation: [{ note: '2026.006' }, { note: '2026.002' }],
    });
    const april = await situation({ date: '2027-04-01' });
    expect(april.structuredContent).toMatchObject({
      production: [{ note: '2026.006' }, { note: '2026.004' }],
    });
  });

  it('agrupa as publicações recentes pela NT citada, da fonte mais forte para a mais fraca', async () => {
    const extra = [
      {
        ...BPE_NEWS.items[0]!,
        title: 'Schemas NT 2026.006 Confirmação do Embarque',
        publishedAt: '2026-12-14',
      },
      {
        ...BPE_NEWS.items[0]!,
        title: 'Ato Técnico Conjunto nº 14/2026',
        source: 'Receita Federal e CGIBS',
        category: 'legislation',
        publishedAt: '2026-12-03',
      },
    ];
    const r = await situation({}, [...BPE_NEWS.items, ...extra]);
    const topics = (
      r.structuredContent as { topics: { topic: string | null; items: { strength: string }[] }[] }
    ).topics;
    expect(topics.map((t) => t.topic)).toEqual(['NT 2026.006', 'NT 2026.004', null]);
    expect(topics.at(-1)!.items[0]).toMatchObject({ strength: 'ato publicado' });
    expect(r.text).toContain('Publicações dos últimos 30 dias que podem mudar isso, por assunto:');
  });

  it('avisa quando um anúncio de adiamento é mais novo que o último ato', async () => {
    const items = [
      ...BPE_NEWS.items,
      {
        ...BPE_NEWS.items[0]!,
        title: 'Ato Conjunto nº 12',
        source: 'Receita Federal e CGIBS',
        category: 'legislation',
        publishedAt: '2026-12-09',
      },
      {
        ...BPE_NEWS.items[0]!,
        title: 'Comitê Gestor do IBS, Fazenda e AGU preparam acordo para adiamento da Reforma',
        source: 'Comitê Gestor do IBS',
        category: 'news',
        documents: [],
        taxReform: true,
        publishedAt: '2026-12-15',
      },
    ];
    const r = await situation({ date: '2027-01-01' }, items);
    expect(r.text).toContain('Atenção: "Comitê Gestor do IBS, Fazenda e AGU preparam acordo');
    expect(r.text).toContain('(anúncio, 2026-12-15)');
    expect(r.structuredContent).toMatchObject({ conflicts: [{ date: '2026-12-15' }] });
    // Sem anúncio mais novo que o ato, não há aviso.
    const quiet = await situation({ date: '2027-01-01' }, items.slice(0, -1));
    expect(quiet.text).not.toContain('Atenção');
  });

  it('mostra a obrigatoriedade em vigor e a que ainda vem', async () => {
    const items = [
      ...BPE_NEWS.items,
      {
        ...BPE_NEWS.items[0]!,
        title: 'Ato Conjunto nº 7',
        category: 'legislation',
        publishedAt: '2026-11-11',
        deadlines: [{ what: 'aéreo de passageiros', date: '2027-03-01' }],
      },
    ];
    const before = await situation({ date: '2027-01-01' }, items);
    expect(before.text).toContain('- aéreo de passageiros: a partir de 01/03/2027');
    const after = await situation({ date: '2027-03-01' }, items);
    expect(after.text).toContain('- aéreo de passageiros: em vigor desde 01/03/2027');
  });

  it('recusa data fora do formato e diz que os prazos só existem para o BP-e', async () => {
    await expect(situation({ date: '01/01/2027' })).rejects.toThrow('AAAA-MM-DD');
    const r = await situation({ document: 'NFe' });
    expect(r.text).toContain('Os prazos das Notas Técnicas só são lidos para o BP-e.');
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
  });

  it('diz que agora é a janela no domingo de manhã', async () => {
    const r = await call('get_svrs_maintenance', {}, SUNDAY_8AM);
    expect(r.text).toContain('Agora é a janela');
  });
});
