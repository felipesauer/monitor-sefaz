import { describe, expect, it } from 'vitest';
import type { HistoryFileDTO, NfseFileDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import {
  escapeXml,
  feedPath,
  feedTitle,
  NFSE_FEED_PATH,
  renderIncidentFeed,
  renderNfseFeed,
} from '../src/lib/feed.js';
import { renderBadges } from '../src/lib/badges.js';
import { reportFixture } from './reportsFixture.js';

const NOW = '2026-12-15T12:00:00.000Z';
const SITE = 'https://exemplo.com.br/monitor/';
const H = 3_600_000;
const at = (hoursAgo: number) => new Date(Date.parse(NOW) - hoursAgo * H).toISOString();
const point = (hoursAgo: number, state: 'OPERATIONAL' | 'DOWN' | 'SLOWDOWN') => ({
  timestamp: at(hoursAgo),
  state,
  cStat: null,
  latencyMs: 100,
});

function service(id: string, state: StatusSnapshotDTO['services'][number]['state']) {
  const [document, uf] = id.split(':') as [string, string];
  return {
    id,
    document: document as StatusSnapshotDTO['services'][number]['document'],
    uf,
    authorizer: uf === 'SP' ? 'SP' : 'SVRS',
    environment: 'production' as const,
    state,
    cStat: null,
    xMotivo: null,
    latencyMs: 100,
    error: null,
    checkedAt: NOW,
  };
}

const status: StatusSnapshotDTO = {
  environment: 'production',
  generatedAt: NOW,
  services: [
    service('NFe:SP', 'OPERATIONAL'),
    service('CTe:SP', 'DOWN'),
    service('NFe:AC', 'SLOWDOWN'),
    service('NFe:AL', 'ERROR'),
  ],
};

const history: HistoryFileDTO = {
  updatedAt: NOW,
  series: {
    // Ocorrência já normalizada no SP.
    'NFe:SP': [point(5, 'OPERATIONAL'), point(4, 'DOWN'), point(3, 'OPERATIONAL')],
    // Ocorrência em aberto.
    'CTe:SP': [point(2, 'OPERATIONAL'), point(1, 'DOWN')],
    // Antiga demais para o feed (mais de 7 dias).
    'NFe:AC': [point(200, 'DOWN'), point(199, 'OPERATIONAL')],
  },
};

describe('renderIncidentFeed', () => {
  const xml = renderIncidentFeed(history, status, SITE);

  it('é um RSS 2.0 com link para si mesmo', () => {
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<rss version="2.0"');
    expect(xml).toContain(`<atom:link href="${SITE}feed.xml" rel="self"`);
  });

  it('lista as ocorrências dos últimos 7 dias, a aberta primeiro', () => {
    const titles = [...xml.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)].map((m) => m[1]);
    expect(titles).toEqual([
      '[CT-e] SEFAZ-SP: indisponível',
      '[NF-e] SEFAZ-SP: indisponível, já normalizado',
    ]);
  });

  it('aponta cada item para a página da UF e fixa o guid pelo início', () => {
    expect(xml).toContain(`<link>${SITE}sefaz-sp/</link>`);
    expect(xml).toContain(`<guid isPermaLink="false">CTe:SP:${at(1)}</guid>`);
    expect(xml).toContain('ainda sem normalizar.');
  });
});

describe('renderIncidentFeed por UF', () => {
  const sp = renderIncidentFeed(history, status, SITE, 'SP');
  const ac = renderIncidentFeed(history, status, SITE, 'AC');

  it('se anuncia como o feed da UF, no caminho da página dela', () => {
    expect(sp).toContain('<title>Monitor SEFAZ: ocorrências na SEFAZ-SP</title>');
    expect(sp).toContain(`<atom:link href="${SITE}sefaz-sp/feed.xml" rel="self"`);
    expect(sp).toContain(`<link>${SITE}sefaz-sp/</link>`);
  });

  it('só traz as ocorrências que atingiram a UF', () => {
    expect(sp.match(/<item>/g)).toHaveLength(2);
    expect(ac).not.toContain('<item>');
  });

  it('feedPath e feedTitle casam com o feed geral sem UF', () => {
    expect(feedPath()).toBe('feed.xml');
    expect(feedPath('MT')).toBe('sefaz-mt/feed.xml');
    expect(feedTitle()).toBe('Monitor SEFAZ: ocorrências');
  });
});

describe('quedas da NFS-e Nacional no RSS', () => {
  const nfse: NfseFileDTO = {
    v: 1,
    measuredAt: NOW,
    start: at(24),
    stepMinutes: 15,
    services: [],
    incidents: [
      { id: 'sefin', name: 'Sefin Nacional', start: at(1.5), end: null, detail: 'ECONNREFUSED' },
      { id: 'adn', name: 'ADN (Ambiente de Dados Nacional)', start: at(6), end: at(5.5) },
      // Começou há mais de 7 dias: fica de fora.
      { id: 'adn', name: 'ADN (Ambiente de Dados Nacional)', start: at(200), end: at(199) },
    ],
  };

  it('entram no feed geral na ordem de quando começaram, junto com as da SEFAZ', () => {
    const xml = renderIncidentFeed(history, status, SITE, undefined, undefined, nfse);
    const titles = [...xml.matchAll(/<item>\s*<title>([^<]+)<\/title>/g)].map((m) => m[1]);
    expect(titles).toEqual([
      '[CT-e] SEFAZ-SP: indisponível',
      '[NFS-e] Sefin Nacional: fora do ar',
      '[NF-e] SEFAZ-SP: indisponível, já normalizado',
      '[NFS-e] ADN (Ambiente de Dados Nacional): fora do ar, já normalizado',
    ]);
    const minute = `${at(1.5).slice(0, 16).replace(/[-:]/g, '')}Z`;
    expect(xml).toContain(`<link>${SITE}ocorrencia/#NFSe-sefin-${minute}</link>`);
    expect(xml).toContain('<guid isPermaLink="false">NFSe:sefin:' + at(1.5) + '</guid>');
    expect(xml).toContain('ainda sem normalizar. Erro na primeira rodada fora: ECONNREFUSED.');
  });

  it('ficam fora do feed de cada UF', () => {
    const xml = renderIncidentFeed(history, status, SITE, 'SP', undefined, nfse);
    expect(xml).not.toContain('NFS-e');
  });

  it('têm um feed só delas, em nfse-nacional/feed.xml', () => {
    expect(NFSE_FEED_PATH).toBe('nfse-nacional/feed.xml');
    const xml = renderNfseFeed(nfse, SITE);
    expect(xml).toContain(
      `<atom:link href="${SITE}nfse-nacional/feed.xml" rel="self" type="application/rss+xml" />`
    );
    expect(xml).toContain('<title>Monitor SEFAZ: quedas da NFS-e Nacional</title>');
    expect(xml.match(/<item>/g)).toHaveLength(2);
    expect(xml).toContain('normalizado às');
  });

  it('sem o campo incidents (arquivo antigo), o feed sai vazio', () => {
    const { incidents: _, ...old } = nfse;
    expect(renderNfseFeed(old, SITE)).not.toContain('<item>');
  });
});

describe('renderBadges', () => {
  const files = renderBadges(status, Date.parse(NOW));
  const json = (path: string) => {
    const found = files.find((f) => f.path === path);
    if (!found) throw new Error(`sem ${path}`);
    return JSON.parse(found.content) as Record<string, unknown>;
  };

  it('um selo por UF com o pior estado entre os documentos', () => {
    expect(json('badges/sp.json')).toEqual({
      schemaVersion: 1,
      label: 'SEFAZ-SP',
      message: 'fora do ar',
      color: 'red',
      cacheSeconds: 300,
    });
    expect(json('badges/ac.json')).toMatchObject({ message: 'instável', color: 'yellow' });
  });

  it('"sem dados" só quando a UF não tem outra leitura', () => {
    expect(json('badges/al.json')).toMatchObject({ message: 'sem dados', color: 'lightgrey' });
  });

  it('um selo por serviço, com o documento no rótulo', () => {
    expect(json('badges/nfe-sp.json')).toMatchObject({ label: 'NF-e SP', message: 'no ar' });
    expect(json('badges/cte-sp.json')).toMatchObject({ label: 'CT-e SP', message: 'fora do ar' });
  });

  it('publicado com a coleta parada, diz que está desatualizado em vez do último estado', () => {
    const late = renderBadges(status, Date.parse(NOW) + 30 * 60_000);
    const messages = Object.fromEntries(
      late.map((f) => [f.path, (JSON.parse(f.content) as { message: string }).message])
    );
    expect(messages).toMatchObject({
      'badges/sp.json': 'desatualizado',
      'badges/nfe-sp.json': 'desatualizado',
      'badges/al.json': 'sem dados',
    });
  });

  it('UF sem nenhum serviço na coleta fica sem selo', () => {
    expect(files.some((f) => f.path === 'badges/rr.json')).toBe(false);
  });
});

describe('anúncio do relatório mensal no feed geral', () => {
  const recent = reportFixture('2026-11', { generatedAt: at(24) });
  const old = reportFixture('2026-10', { generatedAt: at(24 * 40) });
  const file = { v: 1 as const, months: [old, recent] };

  it('anuncia só o relatório gravado nos últimos 7 dias, com o link da página do mês', () => {
    const xml = renderIncidentFeed(history, status, SITE, undefined, file);
    expect(xml).toContain('<title>Relatório de novembro de 2026</title>');
    expect(xml).toContain('<link>https://exemplo.com.br/monitor/relatorios/2026-11/</link>');
    expect(xml).not.toContain('outubro de 2026');
  });

  it('não entra no feed de uma UF', () => {
    const xml = renderIncidentFeed(history, status, SITE, 'SP', file);
    expect(xml).not.toContain('Relatório de');
  });
});

describe('escapeXml', () => {
  it('tira os caracteres que o XML 1.0 não aceita, para um aviso não invalidar o feed', () => {
    expect(escapeXml('Parada\u0001 <SVRS> & "BP-e"\u000B\uFFFF\tok\n')).toBe(
      'Parada &lt;SVRS&gt; &amp; &quot;BP-e&quot;\tok\n'
    );
  });
});

describe('feed de um estado do SVRS', () => {
  it('traz a volta do estado, mesmo com outro do SVRS ainda fora', () => {
    const shared: HistoryFileDTO = {
      updatedAt: NOW,
      series: {
        'NFe:AC': [point(5, 'OPERATIONAL'), point(4, 'SLOWDOWN'), point(3, 'OPERATIONAL')],
        'NFe:AL': [point(5, 'OPERATIONAL'), point(4, 'DOWN')],
      },
    };
    const ac = renderIncidentFeed(shared, status, SITE, 'AC');
    expect(ac).toContain('normalizado às');
    expect(ac).toContain('UFs afetadas: AC.');
    expect(ac).not.toContain('ainda sem normalizar');
    expect(renderIncidentFeed(shared, status, SITE, 'AL')).toContain('ainda sem normalizar');
  });
});
