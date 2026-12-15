import type { HistoryFileDTO, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { STATE_META } from '../components/serviceState.js';
import { deriveIncidents, type Incident } from './incidents.js';
import { authorizerLabel, DOC_LABEL } from './labels.js';
import { pagePath } from './pages.js';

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

function incidentLink(incident: Incident, siteUrl: string): string {
  const uf = incident.ufs.find((u): u is UF => (ALL_UFS as readonly string[]).includes(u));
  return uf ? `${siteUrl}${pagePath({ kind: 'uf', uf })}` : siteUrl;
}

/**
 * Feed RSS 2.0 das ocorrências dos últimos 7 dias: cada trecho fora do ar ou
 * instável de um autorizador num documento, mais recentes primeiro. O `guid`
 * fica fixo pelo início da ocorrência, então o leitor mostra a mesma entrada
 * atualizada quando ela normaliza, em vez de uma nova.
 */
export function renderIncidentFeed(
  history: HistoryFileDTO,
  status: StatusSnapshotDTO,
  siteUrl: string
): string {
  const now = Date.parse(status.generatedAt);
  const authorizer = new Map(status.services.map((s) => [s.id, s.authorizer]));
  const incidents = deriveIncidents(
    history.series,
    (id) => authorizer.get(id),
    now - FEED_WINDOW_MS
  ).slice(0, FEED_MAX_ITEMS);

  const items = incidents.map((incident) => {
    const guid = `${incident.document}:${incident.authorizer}:${new Date(incident.start).toISOString()}`;
    return [
      '    <item>',
      `      <title>${escapeXml(incidentTitle(incident))}</title>`,
      `      <link>${escapeXml(incidentLink(incident, siteUrl))}</link>`,
      `      <guid isPermaLink="false">${escapeXml(guid)}</guid>`,
      `      <pubDate>${new Date(incident.start).toUTCString()}</pubDate>`,
      `      <description>${escapeXml(incidentDescription(incident))}</description>`,
      '    </item>',
    ].join('\n');
  });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>Monitor SEFAZ: ocorrências</title>',
    `    <link>${escapeXml(siteUrl)}</link>`,
    `    <atom:link href="${escapeXml(`${siteUrl}feed.xml`)}" rel="self" type="application/rss+xml" />`,
    '    <description>Quedas, instabilidades e normalizações dos webservices da SEFAZ nos últimos 7 dias.</description>',
    '    <language>pt-BR</language>',
    `    <lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>`,
    '    <ttl>5</ttl>',
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
