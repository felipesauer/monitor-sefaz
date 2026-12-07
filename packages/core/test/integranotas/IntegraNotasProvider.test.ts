import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  IntegraNotasProvider,
  mapIntegraNotasState,
} from '../../src/integranotas/IntegraNotasProvider.js';
import { ServiceState } from '../../src/domain/types.js';

const here = dirname(fileURLToPath(import.meta.url));
const nfeFixture = readFileSync(join(here, '..', 'fixtures', 'integranotas', 'nfe.json'), 'utf8');
const nfcomFixture = readFileSync(
  join(here, '..', 'fixtures', 'integranotas', 'nfcom.json'),
  'utf8'
);

describe('mapIntegraNotasState', () => {
  it('normal → Operational', () => {
    expect(mapIntegraNotasState('normal')).toBe(ServiceState.Operational);
  });
  it('contingencia → Contingency', () => {
    expect(mapIntegraNotasState('contingencia')).toBe(ServiceState.Contingency);
  });
  it('instavel e lenta → SlowDown', () => {
    expect(mapIntegraNotasState('instavel')).toBe(ServiceState.SlowDown);
    expect(mapIntegraNotasState('lenta')).toBe(ServiceState.SlowDown);
  });
  it('parada → Down', () => {
    expect(mapIntegraNotasState('parada')).toBe(ServiceState.Down);
  });
  it('ignora maiúsculas', () => {
    expect(mapIntegraNotasState('Normal')).toBe(ServiceState.Operational);
  });
  it('situação desconhecida → Error', () => {
    expect(mapIntegraNotasState('manutencao')).toBe(ServiceState.Error);
  });
});

describe('IntegraNotasProvider', () => {
  it('parseia a fixture real de NF-e (27 UFs, todas operacionais)', async () => {
    const provider = new IntegraNotasProvider(async () => nfeFixture);
    const { rows } = await provider.fetch(DocumentType.NFe);
    expect(rows).toHaveLength(27);
    expect(rows.map((r) => r.uf)).toContain('SP');
    expect(rows.every((r) => r.state === ServiceState.Operational)).toBe(true);
  });

  it('parseia a fixture real de NFCom (27 UFs) pela rota nfcom', async () => {
    const urls: string[] = [];
    const provider = new IntegraNotasProvider(async (url) => {
      urls.push(url);
      return nfcomFixture;
    });
    const { rows } = await provider.fetch(DocumentType.NFCom);
    expect(urls[0]).toBe('https://integranotas.com.br/api/sefaz/nfcom');
    expect(rows).toHaveLength(27);
    expect(rows.map((r) => r.uf)).toContain('MG');
  });

  it('não conta o aquecimento da conexão na latência (ADR-23)', async () => {
    let t = 0;
    const fetcher = Object.assign(
      async () => {
        t += 120; // a resposta da API
        return nfeFixture;
      },
      {
        warmUp: async () => {
          t += 2000; // abrir a conexão de longe
        },
      }
    );
    const provider = new IntegraNotasProvider(fetcher, () => t);
    const { fetchLatencyMs } = await provider.fetch(DocumentType.NFe);
    expect(fetchLatencyMs).toBe(120);
  });

  it('mede a latência de rede do fetch (now injetável)', async () => {
    // relógio avança 137ms entre o início e o fim da requisição
    let t = 1000;
    const clock = (): number => t;
    const provider = new IntegraNotasProvider(async () => {
      t += 137;
      return nfeFixture;
    }, clock);
    const { fetchLatencyMs } = await provider.fetch(DocumentType.NFe);
    expect(fetchLatencyMs).toBe(137);
  });

  // Sleeper fake para os testes de erro não dormirem os retries de verdade.
  const skipSleep = async (): Promise<void> => {};

  const payloadOf = (estados: unknown): string =>
    JSON.stringify({ tipo: 'nfe', consultado_em: '2026-12-07T14:00:00+00:00', estados });

  it('mapeia situação, tempo médio e ignora UF inválida', async () => {
    const payload = payloadOf([
      { uf: 'SP', situacao: 'lenta', tempo_medio: 7, svc_disponivel: true },
      { uf: 'rj', situacao: 'parada', tempo_medio: null, svc_disponivel: false },
      { uf: 'AN', situacao: 'normal', tempo_medio: 1, svc_disponivel: false },
    ]);
    const provider = new IntegraNotasProvider(async () => payload);
    const { rows } = await provider.fetch(DocumentType.NFe);
    expect(rows).toEqual([
      { uf: 'SP', state: ServiceState.SlowDown, tMedSeconds: 7 },
      { uf: 'RJ', state: ServiceState.Down, tMedSeconds: null },
    ]);
  });

  it('lança quando o payload não tem a lista de estados', async () => {
    // A rota antiga passou a devolver HTML; o formato antigo (dados.labels) também
    // tem de ser recusado, para o consenso saber que a fonte falhou.
    const provider = new IntegraNotasProvider(
      async () => JSON.stringify({ dados: { labels: ['SP'] } }),
      undefined,
      skipSleep
    );
    await expect(provider.fetch(DocumentType.NFe)).rejects.toThrow(/estados/);
  });

  it('lança quando a lista de estados vem vazia', async () => {
    const provider = new IntegraNotasProvider(async () => payloadOf([]), undefined, skipSleep);
    await expect(provider.fetch(DocumentType.NFe)).rejects.toThrow(/estados/);
  });

  it('lança quando um estado vem sem situação', async () => {
    const provider = new IntegraNotasProvider(
      async () => payloadOf([{ uf: 'SP', tempo_medio: 1 }]),
      undefined,
      skipSleep
    );
    await expect(provider.fetch(DocumentType.NFe)).rejects.toThrow(/situacao/);
  });

  it('lança quando a resposta é HTML', async () => {
    const provider = new IntegraNotasProvider(
      async () => '<!DOCTYPE html><html></html>',
      undefined,
      skipSleep
    );
    await expect(provider.fetch(DocumentType.NFe)).rejects.toThrow();
  });

  it('cobre os 6 documentos suportados', () => {
    const provider = new IntegraNotasProvider(async () => nfeFixture);
    const docs = provider.supportedDocuments();
    expect(docs).toContain(DocumentType.MDFe);
    expect(docs).toContain(DocumentType.DCe);
    expect(docs).toContain(DocumentType.NFCom);
    expect(docs).toHaveLength(6);
  });

  // Sleeper fake: não dorme de verdade, só registra os atrasos pedidos.
  const noSleep = (delays: number[]) => async (ms: number) => {
    delays.push(ms);
  };
  const fixedRandom = (): number => 0.5; // jitter neutro → backoff = 500 × attempt

  it('faz retry com backoff e tem sucesso após uma falha transitória', async () => {
    const delays: number[] = [];
    let calls = 0;
    const provider = new IntegraNotasProvider(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error('ECONNRESET transitório');
        return nfeFixture;
      },
      () => 0,
      noSleep(delays),
      fixedRandom
    );
    const { rows } = await provider.fetch(DocumentType.NFe);
    expect(calls).toBe(2); // falhou 1×, sucesso na 2ª
    expect(rows).toHaveLength(27);
    expect(delays).toEqual([500]); // um backoff entre a 1ª e a 2ª tentativa
  });

  it('lança após esgotar as tentativas (parse estrito preservado)', async () => {
    const delays: number[] = [];
    let calls = 0;
    const provider = new IntegraNotasProvider(
      async () => {
        calls += 1;
        throw new Error('sempre falha');
      },
      () => 0,
      noSleep(delays),
      fixedRandom
    );
    await expect(provider.fetch(DocumentType.NFe)).rejects.toThrow(/sempre falha/);
    expect(calls).toBe(3); // attempts=3 por padrão
    expect(delays).toEqual([500, 1000]); // backoff só ENTRE tentativas, não após a última
  });
});
