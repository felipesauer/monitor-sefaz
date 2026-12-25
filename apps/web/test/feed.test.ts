import { describe, expect, it } from 'vitest';
import {
  emptyIncidentArchive,
  recordIncidentRound,
  type IncidentArchiveDTO,
  type IncidentRunDTO,
  type NfseFileDTO,
  type ServiceStateValue,
  type StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import {
  feedPath,
  feedTitle,
  NFSE_FEED_PATH,
  renderIncidentFeed,
  renderNfseFeed,
} from '../src/lib/feed.js';
import { renderBadges, renderNfseBadge } from '../src/lib/badges.js';
import { reportFixture } from './reportsFixture.js';

const NOW = '2026-12-15T12:00:00.000Z';
const SITE = 'https://exemplo.com.br/monitor/';
const H = 3_600_000;
const at = (hoursAgo: number) => new Date(Date.parse(NOW) - hoursAgo * H).toISOString();
const NOW_MS = Date.parse(NOW);
const run = (
  id: string,
  startHoursAgo: number,
  endHoursAgo: number | null,
  state: IncidentRunDTO['state'] = 'DOWN'
): IncidentRunDTO => ({
  id,
  authorizer: id.endsWith(':SP') ? 'SP' : 'SVRS',
  state,
  start: at(startHoursAgo),
  end: endHoursAgo === null ? null : at(endHoursAgo),
});
const archiveOf = (...runs: IncidentRunDTO[]): IncidentArchiveDTO => ({
  v: 1,
  since: at(24 * 30),
  updatedAt: NOW,
  runs,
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

const archive = archiveOf(
  // Ocorrência já normalizada no SP.
  run('NFe:SP', 4, 3),
  // Ocorrência em aberto.
  run('CTe:SP', 1, null),
  // Antiga demais para o feed (voltou há mais de 7 dias).
  run('NFe:AC', 200, 199)
);

describe('renderIncidentFeed', () => {
  const xml = renderIncidentFeed(archive, NOW_MS, SITE);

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
  const sp = renderIncidentFeed(archive, NOW_MS, SITE, 'SP');
  const ac = renderIncidentFeed(archive, NOW_MS, SITE, 'AC');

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
    const xml = renderIncidentFeed(archive, NOW_MS, SITE, undefined, undefined, nfse);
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
    expect(xml).toContain(
      'ainda sem normalizar. Erro na primeira leitura fora do ar: ECONNREFUSED.'
    );
  });

  it('ficam fora do feed de cada UF', () => {
    const xml = renderIncidentFeed(archive, NOW_MS, SITE, 'SP', undefined, nfse);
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
    const old = { ...nfse };
    delete old.incidents;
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

describe('renderNfseBadge', () => {
  type Over = { status?: 'online' | 'slow' | 'offline'; unread?: boolean; environment?: string };
  const selo = (services: Over[], now = NOW_MS) => {
    const file = {
      measuredAt: NOW,
      services: services.map((s) => ({ environment: 'producao', status: 'online', ...s })),
    } as unknown as NfseFileDTO;
    const { path, content } = renderNfseBadge(file, now);
    expect(path).toBe('badges/nfse.json');
    return JSON.parse(content) as Record<string, unknown>;
  };

  it.each([
    ['no ar', 'brightgreen', [{}, { environment: 'producao-restrita', status: 'offline' }]],
    ['lenta', 'yellow', [{}, { status: 'slow' }]],
    ['fora do ar', 'red', [{ status: 'slow' }, { status: 'offline' }]],
    ['sem dados', 'lightgrey', [{}, { unread: true }]],
    ['sem dados', 'lightgrey', []],
  ] as [string, string, Over[]][])('%s', (message, color, services) => {
    expect(selo(services)).toEqual({
      schemaVersion: 1,
      label: 'NFS-e Nacional',
      message,
      color,
      cacheSeconds: 300,
    });
  });

  it('com a medição velha, diz que está desatualizado', () => {
    expect(selo([{}], NOW_MS + 45 * 60_000)).toMatchObject({ message: 'desatualizado' });
  });
});

describe('anúncio do relatório mensal no feed geral', () => {
  const recent = reportFixture('2026-11', { generatedAt: at(24) });
  const old = reportFixture('2026-10', { generatedAt: at(24 * 40) });
  const file = { v: 1 as const, months: [old, recent] };

  it('anuncia só o relatório gravado nos últimos 7 dias, com o link da página do mês', () => {
    const xml = renderIncidentFeed(archive, NOW_MS, SITE, undefined, file);
    expect(xml).toContain('<title>Relatório de novembro de 2026</title>');
    expect(xml).toContain('<link>https://exemplo.com.br/monitor/relatorios/2026-11/</link>');
    expect(xml).not.toContain('outubro de 2026');
  });

  it('não entra no feed de uma UF', () => {
    const xml = renderIncidentFeed(archive, NOW_MS, SITE, 'SP', file);
    expect(xml).not.toContain('Relatório de');
  });
});

describe('feed de um estado do SVRS', () => {
  it('traz a volta do estado, mesmo com outro do SVRS ainda fora', () => {
    const shared = archiveOf(run('NFe:AC', 4, 3, 'SLOWDOWN'), run('NFe:AL', 4, null));
    const ac = renderIncidentFeed(shared, NOW_MS, SITE, 'AC');
    expect(ac).toContain('normalizado às');
    expect(ac).toContain('UFs afetadas: AC.');
    expect(ac).not.toContain('ainda sem normalizar');
    expect(renderIncidentFeed(shared, NOW_MS, SITE, 'AL')).toContain('ainda sem normalizar');
  });
});

describe('ocorrência que terminou por falta de leitura no RSS', () => {
  const unread = { ...run('NFe:AC', 30, 29), lastReadAt: at(29) };

  it('diz "sem leitura desde", e não que normalizou, com o mesmo guid', () => {
    const xml = renderIncidentFeed(archiveOf(unread), NOW_MS, SITE);
    expect(xml).toContain('<title>[NF-e] SVRS: indisponível, sem leitura</title>');
    expect(xml).toContain(
      'Desde 14/12, 03:00 (horário de Brasília), sem leitura desde 14/12, 04:00.'
    );
    expect(xml).not.toContain('normalizado');
    expect(xml).toContain(`NFe:SVRS:${at(30)}</guid>`);
  });

  it('com outro estado que voltou depois, vale a volta dele', () => {
    const xml = renderIncidentFeed(archiveOf(unread, run('NFe:AL', 30, 28)), NOW_MS, SITE);
    expect(xml).toContain('normalizado às 14/12, 05:00.');
    expect(xml).not.toContain('sem leitura');
  });
});

describe('guid das ocorrências, coleta a coleta', () => {
  const STEP = 5 * 60_000;
  const T0 = Date.parse('2026-12-14T00:00:00Z');
  const t = (iso: string) => Date.parse(`2026-12-${iso}:00Z`);

  /** Os `guid` que o feed trouxe em cada coleta, de 5 em 5 minutos. */
  function follow(
    until: number,
    stateOf: (id: string, at: number) => ServiceStateValue,
    uf?: 'AC' | 'AL'
  ): Map<string, { first: number; last: number }> {
    const seen = new Map<string, { first: number; last: number }>();
    let current = emptyIncidentArchive();
    for (let now = T0; now <= until; now += STEP) {
      const services = ['NFe:AC', 'NFe:AL'].map((id) => ({
        id,
        authorizer: 'SVRS',
        state: stateOf(id, now),
      }));
      current = recordIncidentRound(current, services, new Date(now).toISOString());
      const xml = renderIncidentFeed(current, now, SITE, uf);
      for (const [, guid] of xml.matchAll(/<guid[^>]*>([^<]+)</g)) {
        seen.set(guid!, { first: seen.get(guid!)?.first ?? now, last: now });
      }
    }
    return seen;
  }

  it('uma queda de 10 horas é um item só, inteiro, até sair do feed', () => {
    const seen = follow(t('22T12:00'), (id, now) =>
      id === 'NFe:AC' && now >= t('14T12:10') && now < t('14T22:20') ? 'DOWN' : 'OPERATIONAL'
    );
    expect([...seen]).toEqual([
      ['NFe:SVRS:2026-12-14T12:10:00.000Z', { first: t('14T12:10'), last: t('21T22:20') - STEP }],
    ]);
  });

  it('a instabilidade que vira queda continua sendo o mesmo item, com a hora certa da volta', () => {
    const stateOf = (_: string, now: number): ServiceStateValue =>
      now >= t('14T10:10') && now < t('14T10:20')
        ? 'SLOWDOWN'
        : now >= t('14T10:20') && now < t('14T10:35')
          ? 'DOWN'
          : 'OPERATIONAL';
    expect([...follow(t('14T20:00'), stateOf).keys()]).toEqual([
      'NFe:SVRS:2026-12-14T10:10:00.000Z',
    ]);
    const closed = archiveOf(run('NFe:AC', 2, 2 - 25 / 60));
    expect(renderIncidentFeed(closed, NOW_MS, SITE)).toContain('normalizado às 15/12, 07:25.');
  });

  it('o estado que caiu primeiro e voltou antes não muda o item do SVRS ao completar 7 dias', () => {
    const stateOf = (id: string, now: number): ServiceStateValue =>
      id === 'NFe:AC'
        ? now >= t('14T10:00') && now < t('14T11:00')
          ? 'DOWN'
          : 'OPERATIONAL'
        : now >= t('14T10:30') && now < t('14T15:00')
          ? 'DOWN'
          : 'OPERATIONAL';
    const until = t('22T00:00');
    expect([...follow(until, stateOf).keys()]).toEqual(['NFe:SVRS:2026-12-14T10:00:00.000Z']);
    // No feed de cada estado, o começo é o dele.
    expect([...follow(until, stateOf, 'AL').keys()]).toEqual(['NFe:SVRS:2026-12-14T10:30:00.000Z']);
  });
});
