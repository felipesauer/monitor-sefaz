import { describe, expect, it } from 'vitest';
import type { NfseFileDTO, NfseServiceDTO } from '@monitor-sefaz/contracts';
import {
  formatNfseUptime,
  isNfseStale,
  nfseGroups,
  nfseHeadline,
  nfseStrip,
  shortName,
} from '../src/lib/nfse.js';

const service = (id: string, patch: Partial<NfseServiceDTO> = {}): NfseServiceDTO => ({
  id,
  name: id.startsWith('adn') ? 'ADN (Ambiente de Dados Nacional)' : 'Sefin Nacional',
  role: 'x',
  environment: id.endsWith('restrita') ? 'producao-restrita' : 'producao',
  url: `https://${id}.nfse.gov.br/docs`,
  status: 'online',
  httpStatus: 200,
  handshakeMs: 100,
  responseMs: 300,
  since: '2026-12-16T08:00:00.000Z',
  uptime24h: 1,
  uptime7d: 0.99876,
  strip: 'o-sx',
  latency: [300, null, 6000, null],
  ...patch,
});

const file = (services: NfseServiceDTO[]): NfseFileDTO => ({
  v: 1,
  measuredAt: '2026-12-16T10:00:00.000Z',
  start: '2026-12-16T09:00:00.000Z',
  stepMinutes: 15,
  services,
});

describe('NFS-e Nacional', () => {
  it('separa produção de produção restrita', () => {
    const f = file([service('sefin'), service('sefin-restrita'), service('adn')]);
    const g = nfseGroups(f);
    expect(g.production.map((s) => s.id)).toEqual(['sefin', 'adn']);
    expect(g.restricted.map((s) => s.id)).toEqual(['sefin-restrita']);
  });

  it('a frase do topo olha só produção, com o pior estado', () => {
    expect(nfseHeadline(file([service('sefin'), service('adn')])).status).toBe('online');
    expect(nfseHeadline(file([service('sefin', { status: 'offline' }), service('adn')]))).toEqual({
      status: 'offline',
      text: 'Sefin Nacional não respondeu na última medição.',
    });
    expect(
      nfseHeadline(
        file([service('sefin', { status: 'offline' }), service('adn', { status: 'offline' })])
      ).text
    ).toBe('A NFS-e Nacional não respondeu na última medição.');
    expect(
      nfseHeadline(file([service('sefin', { status: 'slow' }), service('adn', { status: 'slow' })]))
        .text
    ).toBe('Sefin Nacional e ADN responderam devagar na última medição.');
    expect(
      nfseHeadline(file([service('sefin'), service('adn-restrita', { status: 'offline' })])).status
    ).toBe('online');
  });

  it('a frase do topo não trata a API sem leitura como fora nem como no ar', () => {
    const unread = { unread: true, status: 'offline' as const };
    expect(nfseHeadline(file([service('sefin', unread), service('adn', unread)]))).toEqual({
      status: 'unread',
      text: 'Sem leitura da NFS-e Nacional na última medição: a falha foi na rede da coleta, e uma sonda no Brasil alcançou o servidor.',
    });
    expect(nfseHeadline(file([service('sefin', { unread: true }), service('adn')]))).toEqual({
      status: 'unread',
      text: 'ADN respondeu na última medição. Sefin Nacional ficou sem leitura.',
    });
    expect(
      nfseHeadline(file([service('sefin', { status: 'offline' }), service('adn', unread)]))
    ).toEqual({
      status: 'offline',
      text: 'Sefin Nacional não respondeu na última medição. ADN ficou sem leitura.',
    });
  });

  it('lista três APIs sem leitura com vírgula e "e" antes da última', () => {
    expect(
      nfseHeadline(
        file([
          service('sefin'),
          service('adn', { unread: true }),
          service('consulta', { unread: true, name: 'Consulta (homologação)' }),
          service('emissao', { unread: true, name: 'Emissão' }),
        ])
      )
    ).toEqual({
      status: 'unread',
      text: 'Sefin Nacional respondeu na última medição. ADN, Consulta e Emissão ficaram sem leitura.',
    });
  });

  it('desenha as 24 h com o início de cada faixa', () => {
    const f = file([service('sefin')]);
    const cells = nfseStrip(f, f.services[0]!);
    expect(cells.map((c) => c.state)).toEqual(['OPERATIONAL', null, 'SLOWDOWN', 'DOWN']);
    expect(cells[1]?.start).toBe(Date.parse('2026-12-16T09:15:00.000Z'));
  });

  it('formata o uptime e avisa da medida velha', () => {
    expect(formatNfseUptime(0.99876)).toBe('99,87%');
    expect(formatNfseUptime(1)).toBe('100,00%');
    expect(formatNfseUptime(2_496 / 2_500)).toBe('99,84%');
    expect(formatNfseUptime(9_999 / 10_000)).toBe('99,99%');
    expect(formatNfseUptime(null)).toBeNull();
    const f = file([]);
    expect(isNfseStale(f, Date.parse('2026-12-16T10:20:00.000Z'))).toBe(false);
    expect(isNfseStale(f, Date.parse('2026-12-16T10:35:00.000Z'))).toBe(true);
    expect(shortName(service('adn'))).toBe('ADN');
  });
});
