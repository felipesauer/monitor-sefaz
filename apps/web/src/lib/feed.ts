import type {
  HistoryFileDTO,
  MonthlyReportsFileDTO,
  StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { STATE_META } from '../components/serviceState.js';
import { deriveIncidents, type Incident } from './incidents.js';
import { authorizerLabel, DOC_LABEL } from './labels.js';
import { pagePath } from './pages.js';
import { reportFeedItem } from './reports.js';

/** O feed cobre o mesmo período do history.json publicado. */
export const FEED_WINDOW_MS = 7 * 24 * 3_600_000;
/** Teto de itens: leitores de RSS não precisam de mais que isso. */
export const FEED_MAX_ITEMS = 50;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function incidentTitle(incident: Incident): string {
  const doc = DOC_LABEL[incident.document] ?? incident.document;
  const who = authorizerLabel(incident.authorizer);
  const state = STATE_META[incident.state].label.toLowerCase();
  const status = incident.end === null ? state : `${state}, já normalizado`;
  return `[${doc}] ${who}: ${status}`;
}

function incidentDescription(incident: Incident): string {
  const ufs = `UFs afetadas: ${incident.ufs.join(', ')}.`;
  const since = `Desde ${formatTime(incident.start)} (horário de Brasília)`;
  const until =
    incident.end === null
      ? ', ainda sem normalizar.'
      : `, normalizado às ${formatTime(incident.end)}.`;
  return `${ufs} ${since}${until}`;
}

function incidentLink(incident: Incident, siteUrl: string, only?: UF): string {
  const uf = only ?? incident.ufs.find((u): u is UF => (ALL_UFS as readonly string[]).includes(u));
  return uf ? `${siteUrl}${pagePath({ kind: 'uf', uf })}` : siteUrl;
}

/** Caminho do feed, relativo à raiz do site: "feed.xml" ou "sefaz-sp/feed.xml". */
export function feedPath(uf?: UF): string {
  return uf ? `${pagePath({ kind: 'uf', uf })}feed.xml` : 'feed.xml';
}

function feedDescription(uf?: UF): string {
  const where = uf ? ` que atingiram a SEFAZ-${uf}` : ' dos webservices da SEFAZ';
  return `Quedas, instabilidades e normalizações${where} nos últimos 7 dias.`;
}

/** Título do feed, o mesmo no canal e na tag que anuncia o feed na página. */
export function feedTitle(uf?: UF): string {
  return uf ? `Monitor SEFAZ: ocorrências na SEFAZ-${uf}` : 'Monitor SEFAZ: ocorrências';
}

/**
 * Feed RSS 2.0 das ocorrências dos últimos 7 dias: cada trecho fora do ar ou
 * instável de um autorizador num documento, mais recentes primeiro. O `guid`
 * fica fixo pelo início da ocorrência, então o leitor mostra a mesma entrada
 * atualizada quando ela normaliza, em vez de uma nova.
 *
 * Com `uf`, o feed só traz as ocorrências que atingiram aquela UF (uma queda do
 * SVRS entra no feed de cada UF que ele atende) e cada item aponta para a
 * página dela.
 *
 * Sem `uf`, o feed também anuncia o relatório mensal gravado nos últimos 7
 * dias (`reports`), no dia 1 de cada mês.
 */
export function renderIncidentFeed(
  history: HistoryFileDTO,
  status: StatusSnapshotDTO,
  siteUrl: string,
  uf?: UF,
  reports?: MonthlyReportsFileDTO
): string {
  const now = Date.parse(status.generatedAt);
  const authorizer = new Map(status.services.map((s) => [s.id, s.authorizer]));
  const incidents = deriveIncidents(
    history.series,
    (id) => authorizer.get(id),
    now - FEED_WINDOW_MS
  )
    .filter((incident) => !uf || incident.ufs.includes(uf))
    .slice(0, FEED_MAX_ITEMS);

  const items = incidents.map((incident) => {
    const guid = `${incident.document}:${incident.authorizer}:${new Date(incident.start).toISOString()}`;
    return [
      '    <item>',
      `      <title>${escapeXml(incidentTitle(incident))}</title>`,
      `      <link>${escapeXml(incidentLink(incident, siteUrl, uf))}</link>`,
      `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
      `      <pubDate>${new Date(incident.start).toUTCString()}</pubDate>`,
      `      <description>${escapeXml(incidentDescription(incident))}</description>`,
      '    </item>',
    ].join('\n');
  });

  const announced = uf
    ? []
    : (reports?.months ?? [])
        .filter((r) => {
          const at = Date.parse(r.generatedAt);
          return at <= now && at > now - FEED_WINDOW_MS;
        })
        .map((r) => reportFeedItem(r, siteUrl));

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(feedTitle(uf))}</title>`,
    `    <link>${escapeXml(uf ? `${siteUrl}${pagePath({ kind: 'uf', uf })}` : siteUrl)}</link>`,
    `    <atom:link href="${escapeXml(`${siteUrl}${feedPath(uf)}`)}" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml(feedDescription(uf))}</description>`,
    '    <language>pt-BR</language>',
    `    <lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>`,
    '    <ttl>5</ttl>',
    ...announced,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
