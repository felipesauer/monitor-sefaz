import { describe, expect, it } from 'vitest';
import { TOOLS, parseMonthlyReports, parseUptimeDaily } from '../src/index.js';
import { firstOfLastDays, percentText } from '../src/uptime.js';
import { MONTHLY_REPORTS, WEDNESDAY_1PM, fakeData } from './helpers.js';

const uptime = TOOLS.find((t) => t.name === 'get_sefaz_uptime')!;

async function call(
  args: Record<string, unknown> = {},
  data: Parameters<typeof fakeData>[0] = {},
  now = WEDNESDAY_1PM
) {
  const r = await uptime.run(args, { data: fakeData(data), now: () => now });
  return { text: r.content[0]!.text, data: r.structuredContent! };
}

const fail = (message: string) => async () => {
  throw new Error(message);
};

describe('get_sefaz_uptime', () => {
  it('mês fechado sai do relatório, com as ocorrências do mês', async () => {
    const r = await call(
      { uf: 'MT', document: 'NFe', month: '2026-11' },
      { uptimeDaily: fail('não devia ler os contadores diários') }
    );
    expect(r.text).toContain(
      'NF-e na SEFAZ-MT em 11/2026: 99,9% de disponibilidade (4995 leituras no ar de 5000).'
    );
    expect(r.text).toContain('na SEFAZ-MT, somando todos os documentos: 3.');
    expect(r.text).toContain('https://monitor.example/relatorios/2026-11/');
    expect(r.data).toMatchObject({ percent: 99.9, up: 4995, total: 5000, daysWithData: null });
  });

  it('mês fechado sem filtro traz o total do Brasil e cada documento', async () => {
    const r = await call({ month: '2026-11' });
    expect(r.data).toMatchObject({ percent: 99.95, total: 20_000, daysWithData: 30 });
    expect(r.text).toContain('- CT-e: 99,95% (9995 de 10000)');
    expect(r.text).toContain('Sem leitura: NFC-e,');
  });

  it('documento sem UF lista as UFs, da pior para a melhor', async () => {
    const r = await call({ document: 'NFe', month: '2026-11' });
    expect(r.text).toContain('da menor para a maior: MT 99,9%, SP 100%.');
  });

  it('sem período, vale o mês corrente, somado dos contadores diários', async () => {
    const r = await call(
      { uf: 'MT', document: 'NFe' },
      { monthlyReports: fail('não devia ler os relatórios') }
    );
    expect(r.data).toMatchObject({
      month: '2026-12',
      up: 718,
      total: 726,
      daysWithData: 3,
      incidentsAllDocuments: null,
    });
    expect(r.text).toContain('em 12/2026 (mês em andamento): 98,89%');
    expect(r.text).toContain('Leituras de 01/12/2026 a 16/12/2026: 3 dias com dado.');
  });

  it('os últimos dias contam hoje, no horário de Brasília', async () => {
    expect((await call({ uf: 'MT', document: 'NFe', days: 2 })).data).toMatchObject({ total: 438 });
    expect((await call({ uf: 'MT', document: 'NFe', days: 1 })).data).toMatchObject({ total: 150 });
    // 01:00 UTC do dia 17 ainda é dia 16 em Brasília.
    const night = Date.parse('2026-12-17T01:00:00.000Z');
    expect((await call({ uf: 'MT', document: 'NFe', days: 1 }, {}, night)).data.total).toBe(150);
    expect(firstOfLastDays(night, 180)).toBe('2026-06-20');
  });

  it('sem leitura não vira 100% nem 0%', async () => {
    for (const args of [
      { uf: 'MT', document: 'BPe' },
      { uf: 'AC', month: '2026-11' },
      { uf: 'MT', document: 'DCe', month: '2026-11' },
    ]) {
      const r = await call(args);
      expect(r.text).toContain('o monitor não tem o dado');
      expect(r.text).not.toContain('%');
      expect(r.data).toMatchObject({ percent: null, total: 0 });
    }
  });

  it('mês sem registro diz quais têm relatório', async () => {
    const r = await call({ month: '2025-01' });
    expect(r.text).toContain('Sem leitura');
    expect(r.text).toContain('Há relatório de 11/2026 a 11/2026.');
  });

  it('mês fechado ainda sem relatório sai dos contadores diários', async () => {
    const args = { uf: 'MT', document: 'NFe', month: '2026-11' };
    for (const monthlyReports of [async () => [], fail('HTTP 404')]) {
      expect((await call(args, { monthlyReports })).data).toMatchObject({
        percent: 10,
        source: 'uptime-daily',
      });
    }
    // Sem o relatório e sem os dias, é falha de leitura, e não "sem registro".
    await expect(call({ month: '2025-01' }, { monthlyReports: fail('HTTP 500') })).rejects.toThrow(
      'HTTP 500'
    );
  });

  it('recusa período inválido', async () => {
    await expect(call({ month: '2026-13' })).rejects.toThrow('AAAA-MM');
    await expect(call({ month: '2027-01' })).rejects.toThrow('ainda não começou');
    await expect(call({ month: '2026-11', days: 7 })).rejects.toThrow('não os dois');
    await expect(call({ days: 181 })).rejects.toThrow('de 1 a 180');
  });

  it('a porcentagem corta em vez de arredondar', () => {
    expect(percentText([49_999, 50_000])).toBe('99,99%');
    expect(percentText([50_000, 50_000])).toBe('100%');
    expect(percentText([0, 0])).toBe('sem leitura');
  });
});

describe('parseUptimeDaily e parseMonthlyReports', () => {
  it('recusam o arquivo fora do formato e descartam a entrada estragada', () => {
    expect(() => parseUptimeDaily({ updatedAt: 'x' })).toThrow('formato inesperado');
    expect(() => parseMonthlyReports({})).toThrow('formato inesperado');
    const daily = parseUptimeDaily({ updatedAt: 'x', days: { lixo: {}, '2026-12-01': {} } });
    expect(Object.keys(daily.days)).toEqual(['2026-12-01']);
    const good = MONTHLY_REPORTS[0]!;
    expect(
      parseMonthlyReports({ v: 1, months: [good, { ...good, uptime: [2, 1] }, null] })
    ).toEqual([good]);
  });
});
