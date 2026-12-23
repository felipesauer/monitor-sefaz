import { describe, it, expect } from 'vitest';
import {
  brazilLatencySchema,
  monthlyReportsFileSchema,
  nfseFileSchema,
  type MonthlyReportDTO,
  type NfseServiceDTO,
} from '../src/index.js';

const nfseService: NfseServiceDTO = {
  id: 'sefin',
  name: 'Sefin Nacional',
  role: 'Recebe a DPS e emite a NFS-e.',
  environment: 'producao',
  url: 'https://sefin.exemplo/docs',
  status: 'online',
  httpStatus: 200,
  handshakeMs: 180,
  responseMs: 420,
  since: null,
  uptime24h: 1,
  uptime7d: 0.99,
  strip: 'oo-s',
  latency: [420, 410, null, 6100],
};

const nfseFile = {
  v: 1,
  measuredAt: '2026-12-16T11:00:00.000Z',
  start: '2026-12-15T11:15:00.000Z',
  stepMinutes: 15,
  services: [nfseService],
};

describe('nfseFileSchema', () => {
  it('aceita o arquivo da coleta, com o motivo opcional', () => {
    expect(nfseFileSchema.parse(nfseFile)).toEqual(nfseFile);
    const offline = {
      ...nfseService,
      status: 'offline',
      httpStatus: null,
      handshakeMs: null,
      responseMs: null,
      detail: 'sem resposta em 15 s',
      uptime24h: null,
      uptime7d: null,
    };
    expect(nfseFileSchema.safeParse({ ...nfseFile, services: [offline] }).success).toBe(true);
  });

  it('aceita a API sem leitura na rodada, e o arquivo sem o campo', () => {
    const unread = { ...nfseFile, services: [{ ...nfseService, unread: true }] };
    expect(nfseFileSchema.parse(unread)).toEqual(unread);
    expect(nfseFileSchema.parse(nfseFile).services[0]).not.toHaveProperty('unread');
  });

  it('recusa estado, ambiente, versão e frações fora do contrato', () => {
    const bad = (over: Partial<Record<keyof NfseServiceDTO, unknown>>) =>
      nfseFileSchema.safeParse({ ...nfseFile, services: [{ ...nfseService, ...over }] }).success;
    expect(bad({ status: 'down' })).toBe(false);
    expect(bad({ environment: 'homologacao' })).toBe(false);
    expect(bad({ uptime24h: 1.2 })).toBe(false);
    expect(bad({ responseMs: -1 })).toBe(false);
    expect(bad({ latency: [1.5] })).toBe(false);
    expect(nfseFileSchema.safeParse({ ...nfseFile, v: 2 }).success).toBe(false);
    expect(nfseFileSchema.safeParse({ ...nfseFile, stepMinutes: 0 }).success).toBe(false);
  });
});

const report: MonthlyReportDTO = {
  month: '2026-12',
  generatedAt: '2027-01-01T03:05:00.000Z',
  firstDay: '2026-12-08',
  lastDay: '2026-12-31',
  days: 24,
  uptime: [9_990, 10_000],
  documents: { NFe: [4_995, 5_000] },
  ufs: [{ uf: 'MT', uptime: [4_990, 5_000], documents: { NFe: [4_990, 5_000] }, incidents: 1 }],
  incidentCount: 1,
  longestIncidents: [
    {
      document: 'NFe',
      authorizer: 'MT',
      ufs: ['MT'],
      state: 'DOWN',
      start: '2026-12-20T13:00:00.000Z',
      end: null,
    },
  ],
  incidentsSince: null,
};

describe('monthlyReportsFileSchema', () => {
  it('aceita o arquivo vazio e um mês com ocorrência ainda aberta', () => {
    expect(monthlyReportsFileSchema.parse({ v: 1, months: [] })).toEqual({ v: 1, months: [] });
    expect(monthlyReportsFileSchema.parse({ v: 1, months: [report] }).months[0]).toEqual(report);
  });

  it('recusa mês fora de AAAA-MM, contagem negativa ou quebrada e estado desconhecido', () => {
    const bad = (over: Partial<Record<keyof MonthlyReportDTO, unknown>>) =>
      monthlyReportsFileSchema.safeParse({ v: 1, months: [{ ...report, ...over }] }).success;
    expect(bad({ month: '2026-1' })).toBe(false);
    expect(bad({ month: 'dezembro' })).toBe(false);
    expect(bad({ uptime: [-1, 10] })).toBe(false);
    expect(bad({ uptime: [1.5, 10] })).toBe(false);
    expect(bad({ uptime: [1] })).toBe(false);
    expect(bad({ days: -1 })).toBe(false);
    expect(bad({ longestIncidents: [{ ...report.longestIncidents[0], state: 'QUEBRADO' }] })).toBe(
      false
    );
    expect(monthlyReportsFileSchema.safeParse({ v: 2, months: [] }).success).toBe(false);
  });
});

describe('brazilLatencySchema', () => {
  const base = {
    v: 1,
    measuredAt: '2026-12-16T11:00:00.000Z',
    colo: 'GRU',
    services: { 'NFe:SP': 120, 'NFe:MT': null },
  };

  it('aceita a lista da sonda Globalping e o arquivo antigo, sem ela', () => {
    expect(brazilLatencySchema.safeParse(base).success).toBe(true);
    const parsed = brazilLatencySchema.parse({ ...base, globalping: ['NFe:MT'] });
    expect(parsed.globalping).toEqual(['NFe:MT']);
  });

  it('recusa a lista com algo que não seja o id de um serviço', () => {
    expect(brazilLatencySchema.safeParse({ ...base, globalping: [1] }).success).toBe(false);
    expect(brazilLatencySchema.safeParse({ ...base, globalping: 'NFe:MT' }).success).toBe(false);
  });
});
