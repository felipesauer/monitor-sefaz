import { describe, expect, it } from 'vitest';
import { TOOLS, groupIncidents, parseDoc, parseUf, type Tool } from '../src/index.js';
import { INCIDENTS, NEWS, SUNDAY_8AM, WEDNESDAY_1PM, fakeData } from './helpers.js';

function tool(name: string): Tool {
  const found = TOOLS.find((t) => t.name === name);
  if (!found) throw new Error(`sem ${name}`);
  return found;
}

async function call(name: string, args: Record<string, unknown> = {}, now = WEDNESDAY_1PM) {
  const result = await tool(name).run(args, { data: fakeData(), now: () => now });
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
    expect(r.text).toContain('O monitor não lê BP-e em SP');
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
    expect(r.text).toContain('Últimos 7 dias: 2 ocorrência(s)');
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
      'Nenhuma queda ou instabilidade registrada nos últimos 7 dias (SEFAZ-RJ).'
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
      '- 2026-12-08 · Informe Técnico · Portal do CT-e: Informe sobre o CT-e'
    );
  });

  it('filtra por documento e limite', async () => {
    const r = await call('list_sefaz_news', { document: 'CTe', limit: 1 });
    expect(r.text).toContain('Informe sobre o CT-e');
    expect(r.text).not.toContain('2026.002');
  });

  it('mostra a data de produção da versão vigente da Nota Técnica', async () => {
    const note = {
      ...NEWS.items[0]!,
      rollout: [{ production: '03/08/2026' }, { production: 'Implementação futura' }],
    };
    const r = await tool('list_sefaz_news').run(
      {},
      {
        data: fakeData({ news: async () => ({ ...NEWS, items: [note] }) }),
        now: () => WEDNESDAY_1PM,
      }
    );
    expect(r.content[0]?.text).toContain('2026.002 · Produção: Implementação futura (https://');
    expect(r.content[0]?.text).not.toContain('03/08/2026');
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

  it('diz que agora é a janela no domingo de manhã', async () => {
    const r = await call('get_svrs_maintenance', {}, SUNDAY_8AM);
    expect(r.text).toContain('Agora é a janela');
  });
});
