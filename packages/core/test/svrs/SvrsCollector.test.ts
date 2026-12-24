import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import { SvrsCollector, clockAge } from '../../src/svrs/SvrsCollector.js';
import { SvrsProvider, type SvrsFetcher } from '../../src/svrs/SvrsProvider.js';
import { ServiceState } from '../../src/domain/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string): string =>
  readFileSync(resolve(here, '../fixtures/svrs', name), 'latin1');

/** Fetcher que serve a fixture do documento pedido pela URL. */
const fixtureFetcher: SvrsFetcher = async (url) => {
  if (url.includes('/Nfe/')) return fixture('nfe-disponibilidade.html');
  if (url.includes('/Nfce/')) return fixture('nfce-disponibilidade.html');
  if (url.includes('/Cte/')) return fixture('cte-disponibilidade.html');
  if (url.includes('/Mdfe/')) return fixture('mdfe-disponibilidade.html');
  if (url.includes('/Bpe/')) return fixture('bpe-disponibilidade.html');
  if (url.includes('/Nfcom/')) return fixture('nfcom-disponibilidade.html');
  if (url.includes('/Nf3e/')) return fixture('nf3e-disponibilidade.html');
  throw new Error(`URL inesperada: ${url}`);
};

/** As páginas foram guardadas em horas diferentes: aqui a idade delas não importa. */
const collectorOf = (fetcher: SvrsFetcher): SvrsCollector =>
  new SvrsCollector(new SvrsProvider(fetcher), undefined, undefined, Number.POSITIVE_INFINITY);

describe('SvrsCollector', () => {
  it('expande o status do SVRS por UF, com cStat real e source "svrs"', async () => {
    const collector = collectorOf(fixtureFetcher);
    const out = await collector.collect();

    expect(out.length).toBeGreaterThan(0);
    for (const s of out) {
      expect(s.source).toBe('svrs');
    }

    // O RS de NF-e vem da seção SEFAZ-RS; deve estar presente e operacional no snapshot.
    const rsNfe = out.find((s) => s.uf === 'RS' && s.document === DocumentType.NFe);
    expect(rsNfe).toBeDefined();
    expect(rsNfe!.state).toBe(ServiceState.Operational);
    expect(rsNfe!.cStat).not.toBeNull();

    // MDF-e é nacional no SVRS: deve cobrir várias UFs.
    const mdfe = out.filter((s) => s.document === DocumentType.MDFe);
    expect(mdfe.length).toBeGreaterThan(1);
  });

  it('cobre o BP-e só nas UFs que o SVRS autoriza', async () => {
    const collector = collectorOf(fixtureFetcher);
    const bpe = (await collector.collect()).filter((s) => s.document === DocumentType.BPe);

    // MG, MS, MT, PR e SP autorizam o BP-e em ambiente próprio, fora desta página.
    expect(bpe).toHaveLength(22);
    for (const uf of ['MG', 'MS', 'MT', 'PR', 'SP']) {
      expect(bpe.some((s) => s.uf === uf)).toBe(false);
    }
    const rs = bpe.find((s) => s.uf === 'RS');
    expect(rs?.authorizer).toBe('SVRS');
    expect(rs?.state).toBe(ServiceState.Operational);
  });

  it('não atribui ao SVRS o CT-e de AP, PE e RR, que autorizam na SVSP', async () => {
    const collector = collectorOf(fixtureFetcher);
    const cte = (await collector.collect()).filter((s) => s.document === DocumentType.CTe);

    for (const uf of ['AP', 'PE', 'RR']) {
      expect(cte.some((s) => s.uf === uf)).toBe(false);
    }
    expect(cte.find((s) => s.uf === 'AC')?.authorizer).toBe('SVRS');
  });

  it('cobre o NF3e só nas UFs que o SVRS autoriza', async () => {
    const collector = collectorOf(fixtureFetcher);
    const nf3e = (await collector.collect()).filter((s) => s.document === DocumentType.NF3e);

    // MG, MS, MT e PR autorizam o NF3e em ambiente próprio, fora desta página.
    expect(nf3e).toHaveLength(23);
    for (const uf of ['MG', 'MS', 'MT', 'PR']) {
      expect(nf3e.some((s) => s.uf === uf)).toBe(false);
    }
  });

  it('cobre a NFCom só nas UFs que o SVRS autoriza', async () => {
    const collector = collectorOf(fixtureFetcher);
    const nfcom = (await collector.collect()).filter((s) => s.document === DocumentType.NFCom);

    // MG, MS e MT autorizam a NFCom em ambiente próprio, fora desta página.
    expect(nfcom).toHaveLength(24);
    for (const uf of ['MG', 'MS', 'MT']) {
      expect(nfcom.some((s) => s.uf === uf)).toBe(false);
    }
    expect(nfcom.every((s) => s.authorizer === 'SVRS')).toBe(true);
  });

  it('lê a NFC-e na página da NFC-e, não na da NF-e', async () => {
    const urls: string[] = [];
    const recording: SvrsFetcher = async (url) => {
      urls.push(url);
      return fixtureFetcher(url);
    };
    const out = await collectorOf(recording).collect();

    expect(urls).toContain('https://dfe-portal.svrs.rs.gov.br/Nfce/Disponibilidade');
    // RS autoriza a NFC-e na SEFAZ-RS; as UFs do SVRS vêm da outra seção da página.
    const nfce = out.filter((s) => s.document === DocumentType.NFCe);
    expect(nfce.find((s) => s.uf === 'RS')?.authorizer).toBe('RS');
    expect(nfce.find((s) => s.uf === 'AC')?.authorizer).toBe('SVRS');
  });

  it('propaga o horário de aferição do SVRS em sourceCheckedAt', async () => {
    const collector = collectorOf(fixtureFetcher);
    const out = await collector.collect();
    const withTime = out.filter((s) => s.sourceCheckedAt);
    expect(withTime.length).toBeGreaterThan(0);
    for (const s of withTime) {
      expect(s.sourceCheckedAt).toMatch(/^\d{2}:\d{2}:\d{2}$/);
    }
  });
});

/** Um instante pela hora de Brasília. */
const at = (time: string): number => Date.parse(`2026-12-23T${time}-03:00`);

describe('clockAge', () => {
  it('mede a idade de um horário de Brasília, também na virada do dia', () => {
    expect(clockAge('10:00:00', at('10:02:30'))).toBe(150_000);
    expect(clockAge('23:59:30', at('00:01:00'))).toBe(90_000);
    // 21h em Brasília já é o dia seguinte em UTC.
    expect(clockAge('20:58:00', at('21:01:00'))).toBe(180_000);
  });

  it('o relógio do portal um pouco adiantado não vira leitura de ontem', () => {
    expect(clockAge('10:02:00', at('10:00:00'))).toBe(0);
    expect(clockAge('10:06:00', at('10:00:00'))).toBe(23.9 * 3_600_000);
  });

  it('não adivinha o que não é horário', () => {
    expect(clockAge('25:00:00', at('10:00:00'))).toBeNull();
    expect(clockAge('', at('10:00:00'))).toBeNull();
  });
});

describe('leitura velha do SVRS', () => {
  /** A página da NF-e, com todos os horários trocados, na ordem dada. */
  const page = (times: readonly string[]): string => {
    let n = 0;
    return fixture('nfe-disponibilidade.html').replace(
      /\d{2}:\d{2}:\d{2}/g,
      () => times[n++ % times.length]!
    );
  };
  const nfe = async (times: readonly string[], now: string) => {
    const provider = new SvrsProvider(
      async (url) => {
        if (!url.includes('/Nfe/')) throw new Error('fora do teste');
        return page(times);
      },
      async () => {}
    );
    return new SvrsCollector(provider, undefined, () => at(now)).collect();
  };

  it('fica de fora depois de 15 minutos, e o consenso usa a próxima fonte', async () => {
    expect((await nfe(['10:00:00'], '10:14:00')).length).toBeGreaterThan(0);
    expect(await nfe(['10:00:00'], '10:16:00')).toEqual([]);
  });

  it('continua valendo na virada do dia', async () => {
    const out = await nfe(['23:58:00', '00:01:00'], '00:03:00');
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((s) => s.sourceCheckedAt === '00:01:00')).toBe(true);
    expect(await nfe(['23:40:00'], '00:03:00')).toEqual([]);
  });

  it('um webservice parado não derruba a leitura dos que estão em dia', async () => {
    // De madrugada, o horário parado (03:30 de ontem) é maior que o de agora.
    const out = await nfe(['03:30:37', '01:59:00'], '02:00:00');
    expect(out.length).toBeGreaterThan(0);
    expect(out[0]!.sourceCheckedAt).toBe('01:59:00');
  });

  it('um webservice parado no vermelho não derruba os estados; em dia, derruba', async () => {
    const withRed = async (redTime: string) => {
      let row = 0;
      const html = page(['10:00:00']).replace(/<tr[\s\S]*?<\/tr>/g, (tr) =>
        /3c763d/i.test(tr) && row++ === 0
          ? tr.replace(/#3c763d/gi, '#a94442').replace('10:00:00', redTime)
          : tr
      );
      const provider = new SvrsProvider(
        async (url) => {
          if (!url.includes('/Nfe/')) throw new Error('fora do teste');
          return html;
        },
        async () => {}
      );
      const out = await new SvrsCollector(provider, undefined, () => at('10:02:00')).collect();
      return new Set(out.map((s) => s.state));
    };
    expect(await withRed('10:01:00')).toContain('DOWN');
    expect(await withRed('01:00:00')).toEqual(new Set(['OPERATIONAL']));
  });
});
