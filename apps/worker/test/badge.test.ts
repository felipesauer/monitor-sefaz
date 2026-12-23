import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import {
  encodeKvRound,
  KV_ROUND_KEY,
  statusSnapshotSchema,
  summarySchema,
} from '@monitor-sefaz/contracts';
import {
  BADGE_MAX_AGE_SECONDS,
  badgeFor,
  parseBadgePath,
  renderBadgeSvg,
  textWidth,
} from '../src/badge.js';
import { STALE_AFTER_MS } from '@monitor-sefaz/mcp';
import worker, { type Env } from '../src/index.js';

const summary = summarySchema.parse({
  environment: 'production',
  generatedAt: '2026-12-16T00:00:00.000Z',
  total: 3,
  operational: 2,
  failing: 1,
  availability: 66.7,
  avgLatencyMs: 250,
  byDocument: [],
  byAuthorizer: [],
});

function service(document: string, uf: string, state: string) {
  return {
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat: state === 'OPERATIONAL' ? 107 : 108,
    xMotivo: null,
    latencyMs: 250,
    error: null,
    checkedAt: '2026-12-16T00:00:00.000Z',
  };
}

const status = statusSnapshotSchema.parse({
  environment: 'production',
  generatedAt: '2026-12-16T00:00:00.000Z',
  services: [
    service('NFe', 'MT', 'OPERATIONAL'),
    service('CTe', 'MT', 'DOWN'),
    service('NFCe', 'MT', 'ERROR'),
    service('NFe', 'SP', 'OPERATIONAL'),
    service('NFCe', 'SP', 'ERROR'),
  ],
});

const roundText = encodeKvRound(summary, status, '{}');

function envWithRound(text: string | null): Env {
  const get = vi.fn(async (key: string) => (key === KV_ROUND_KEY ? text : null));
  return { HISTORY: { get } as unknown as KVNamespace };
}

const call = (path: string, env: Env) =>
  worker.fetch(new Request(`https://worker.example${path}`), env);

/** Dois minutos depois da rodada das fixtures. */
const NOW = Date.parse('2026-12-16T00:02:00.000Z');

describe('parseBadgePath', () => {
  it('lê o selo da UF e o de um documento, em qualquer caixa e com hífen', () => {
    expect(parseBadgePath('/api/v1/badge/mt.svg')).toEqual({ uf: 'MT' });
    expect(parseBadgePath('/api/v1/badge/NFe/MT.svg')).toEqual({
      uf: 'MT',
      document: DocumentType.NFe,
    });
    expect(parseBadgePath('/api/v1/badge/nf-e/sp.svg')).toEqual({
      uf: 'SP',
      document: DocumentType.NFe,
    });
    expect(parseBadgePath('/api/v1/badge/mdf-e/sp.SVG')).toEqual({
      uf: 'SP',
      document: DocumentType.MDFe,
    });
  });

  it('ignora o que não é selo e recusa UF ou documento desconhecido', () => {
    expect(parseBadgePath('/api/v1/status')).toBeNull();
    expect(parseBadgePath('/api/v1/badge/XX.svg')).toBe('UF desconhecida: XX');
    expect(parseBadgePath('/api/v1/badge/RPS/MT.svg')).toBe('documento desconhecido: RPS');
  });
});

describe('badgeFor', () => {
  const round = { summary: '', status: JSON.stringify(status), history: '' };

  it('a UF leva o pior estado entre os documentos com leitura', () => {
    expect(badgeFor({ uf: 'MT' }, round, NOW)).toEqual({ label: 'SEFAZ-MT', state: 'DOWN' });
  });

  it('"sem dados" só pesa quando não há outra leitura', () => {
    expect(badgeFor({ uf: 'SP' }, round, NOW).state).toBe('OPERATIONAL');
    expect(badgeFor({ uf: 'SP', document: DocumentType.NFCe }, round, NOW)).toEqual({
      label: 'SEFAZ-SP NFC-e',
      state: 'ERROR',
    });
  });

  it('um documento da UF tem o próprio estado', () => {
    expect(badgeFor({ uf: 'MT', document: DocumentType.NFe }, round, NOW)).toEqual({
      label: 'SEFAZ-MT NF-e',
      state: 'OPERATIONAL',
    });
    expect(badgeFor({ uf: 'MT', document: DocumentType.CTe }, round, NOW).state).toBe('DOWN');
  });

  it('sem rodada gravada, ou sem leitura do pedido, fica "sem dados"', () => {
    expect(badgeFor({ uf: 'MT' }, null).state).toBe('ERROR');
    expect(badgeFor({ uf: 'AC' }, round, NOW).state).toBe('ERROR');
  });

  it('com a rodada velha, diz que está desatualizado, qualquer que fosse o estado', () => {
    const at = Date.parse(status.generatedAt);
    const after = (ms: number) => badgeFor({ uf: 'MT' }, round, at + ms).state;
    expect(after(STALE_AFTER_MS)).toBe('DOWN');
    expect(after(STALE_AFTER_MS + 1)).toBe('STALE');
    expect(after(23 * 60 * 60_000)).toBe('STALE');
  });

  it('rodada sem hora legível também é velha; sem leitura do pedido, segue "sem dados"', () => {
    const undated = { ...round, status: JSON.stringify({ ...status, generatedAt: 'ontem' }) };
    expect(badgeFor({ uf: 'MT' }, undated, NOW).state).toBe('STALE');
    const later = NOW + 24 * 60 * 60_000;
    expect(badgeFor({ uf: 'AC' }, round, later).state).toBe('ERROR');
  });
});

describe('renderBadgeSvg', () => {
  it('desenha rótulo e estado com a cor do estado e texto acessível', () => {
    const svg = renderBadgeSvg('SEFAZ-MT NF-e', 'DOWN');
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg).toContain('aria-label="SEFAZ-MT NF-e: fora do ar"');
    expect(svg).toContain('<title>SEFAZ-MT NF-e: fora do ar</title>');
    expect(svg).toContain('fill="#e05d44"');
    expect(svg).toContain('>fora do ar<');
  });

  it('desatualizado sai cinza, com o texto acessível dizendo o mesmo', () => {
    const svg = renderBadgeSvg('SEFAZ-SP', 'STALE');
    expect(svg).toContain('aria-label="SEFAZ-SP: desatualizado"');
    expect(svg).toContain('fill="#9f9f9f"');
    expect(svg).toContain('>desatualizado<');
  });

  it('a largura acompanha o tamanho dos textos', () => {
    const short = renderBadgeSvg('SEFAZ-MT', 'OPERATIONAL');
    const long = renderBadgeSvg('SEFAZ-MT NFCom', 'CONTINGENCY');
    const width = (svg: string) => Number(/width="(\d+)"/.exec(svg)![1]);
    expect(width(long)).toBeGreaterThan(width(short));
    expect(textWidth('em contingência')).toBe(textWidth('em contingencia'));
  });

  it('escapa caracteres de XML', () => {
    expect(renderBadgeSvg('a<b>&"c', 'ERROR')).toContain('a&lt;b&gt;&amp;&quot;c');
  });
});

describe('Worker /badge', () => {
  beforeEach(() => void vi.useFakeTimers({ now: NOW }));
  afterEach(() => void vi.useRealTimers());

  it('com a coleta parada desde ontem, o selo não segue dizendo o último estado', async () => {
    vi.setSystemTime(NOW + 23 * 60 * 60_000);
    const res = await call('/api/v1/badge/NFe/SP.svg', envWithRound(roundText));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('aria-label="SEFAZ-SP NF-e: desatualizado"');
  });

  it('serve o SVG da rodada com cache de 5 minutos e CORS', async () => {
    const res = await call('/api/v1/badge/CTe/MT.svg', envWithRound(roundText));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('image/svg+xml; charset=utf-8');
    expect(res.headers.get('Cache-Control')).toBe(`public, max-age=${BADGE_MAX_AGE_SECONDS}`);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await res.text()).toContain('SEFAZ-MT CT-e: fora do ar');
  });

  it('sem rodada no KV, mostra "sem dados" em vez de quebrar a imagem', async () => {
    const res = await call('/api/v1/badge/MT.svg', envWithRound(null));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('SEFAZ-MT: sem dados');
  });

  it('responde 404 para UF desconhecida', async () => {
    const res = await call('/api/v1/badge/ZZ.svg', envWithRound(roundText));
    expect(res.status).toBe(404);
  });
});
