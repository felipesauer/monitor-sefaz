import type {
  IncidentArchiveDTO,
  MonthlyReportsFileDTO,
  NfseFileDTO,
  NfseIncidentDTO,
} from '@monitor-sefaz/contracts';
import { ALL_UFS, type UF } from '@monitor-sefaz/catalog';
import { STATE_META } from '../components/serviceState.js';
import { incidentsFromArchive, type Incident } from './incidents.js';
import { authorizerLabel, DOC_LABEL } from './labels.js';
import { feedPath, NFSE_FEED_PATH } from './feedPaths.js';
import { nfseIncidentPath } from './incidentRecord.js';
import { NFSE, pagePath } from './pages.js';

import { reportFeedItem } from './reports.js';

export { feedPath, NFSE_FEED_PATH };

/** O feed traz as ocorrências que ainda estavam abertas neste período. */
export const FEED_WINDOW_MS = 7 * 24 * 3_600_000;
/** Teto de itens: leitores de RSS não precisam de mais que isso. */
export const FEED_MAX_ITEMS = 50;

/**
 * Escapa um texto para o XML do RSS. Tira antes os caracteres que o XML 1.0 não
 * aceita nem escapados (controle, exceto tab e quebras de linha, e U+FFFE/U+FFFF):
 * um só deles, vindo de texto de portal, invalidava o feed inteiro.
 */
export function escapeXml(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- os caracteres de controle são o alvo
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

export function formatFeedTime(ms: number): string {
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
  const status =
    incident.end === null
      ? state
      : `${state}, ${incident.lastReadAt === undefined ? 'já normalizado' : 'sem leitura'}`;
  return `[${doc}] ${who}: ${status}`;
}

function incidentDescription(incident: Incident): string {
  const ufs = `UFs afetadas: ${incident.ufs.join(', ')}.`;
  const since = `Desde ${formatFeedTime(incident.start)} (horário de Brasília)`;
  const until =
    incident.end === null
      ? ', ainda sem normalizar.'
      : incident.lastReadAt === undefined
        ? `, normalizado às ${formatFeedTime(incident.end)}.`
        : `, sem leitura desde ${formatFeedTime(incident.lastReadAt)}.`;
  return `${ufs} ${since}${until}`;
}

function incidentLink(incident: Incident, siteUrl: string, only?: UF): string {
  const uf = only ?? incident.ufs.find((u): u is UF => (ALL_UFS as readonly string[]).includes(u));
  return uf ? `${siteUrl}${pagePath({ kind: 'uf', uf })}` : siteUrl;
}

function feedDescription(uf?: UF): string {
  const where = uf ? ` que atingiram a SEFAZ-${uf}` : ' dos webservices da SEFAZ';
  return `Quedas, instabilidades e normalizações${where} nos últimos 7 dias.`;
}

/** Título do feed, o mesmo no canal e na tag que anuncia o feed na página. */
export function feedTitle(uf?: UF): string {
  return uf ? `Monitor SEFAZ: ocorrências na SEFAZ-${uf}` : 'Monitor SEFAZ: ocorrências';
}

export const NFSE_FEED_TITLE = 'Monitor SEFAZ: quedas da NFS-e Nacional';

/** Um item de RSS com a hora em que começou, para ordenar junto com os outros. */
export interface FeedItem {
  readonly at: number;
  readonly xml: string;
}

/** Um item de RSS. O `guid` fixo faz o leitor atualizar a entrada em vez de repetir. */
export function renderItem(item: {
  title: string;
  link: string;
  guid: string;
  at: number;
  description: string;
}): string {
  return [
    '    <item>',
    `      <title>${escapeXml(item.title)}</title>`,
    `      <link>${escapeXml(item.link)}</link>`,
    `      <guid isPermaLink="false">${escapeXml(item.guid)}</guid>`,
    `      <pubDate>${new Date(item.at).toUTCString()}</pubDate>`,
    `      <description>${escapeXml(item.description)}</description>`,
    '    </item>',
  ].join('\n');
}

/**
 * As quedas da NFS-e Nacional (Sefin Nacional e ADN, produção) que começaram
 * nos últimos 7 dias, como itens de RSS. A coleta só conta uma queda depois de
 * duas rodadas seguidas fora do ar. O `guid` é fixo pelo começo, como nas
 * ocorrências da SEFAZ.
 */
export function nfseFeedItems(file: NfseFileDTO | null | undefined, siteUrl: string): FeedItem[] {
  if (!file) return [];
  const now = Date.parse(file.measuredAt);
  return (file.incidents ?? [])
    .filter((x: NfseIncidentDTO) => {
      const start = Date.parse(x.start);
      return Number.isFinite(start) && start > now - FEED_WINDOW_MS && start <= now;
    })
    .map((x) => {
      const start = Date.parse(x.start);
      const end = x.end === null ? null : Date.parse(x.end);
      const title = `[NFS-e] ${x.name}: fora do ar${end === null ? '' : ', já normalizado'}`;
      const since = `Desde ${formatFeedTime(start)} (horário de Brasília)`;
      const until =
        end === null ? ', ainda sem normalizar.' : `, normalizado às ${formatFeedTime(end)}.`;
      const why = x.detail ? ` Erro na primeira leitura fora do ar: ${x.detail}.` : '';
      return {
        at: start,
        xml: [
          '    <item>',
          `      <title>${escapeXml(title)}</title>`,
          `      <link>${escapeXml(`${siteUrl}${nfseIncidentPath(x)}`)}</link>`,
          `      <guid isPermaLink="false">${escapeXml(`NFSe:${x.id}:${x.start}`)}</guid>`,
          `      <pubDate>${new Date(start).toUTCString()}</pubDate>`,
          `      <description>${escapeXml(`${since}${until}${why}`)}</description>`,
          '    </item>',
        ].join('\n'),
      };
    });
}

/**
 * Feed RSS 2.0 só das quedas da NFS-e Nacional dos últimos 7 dias, para quem
 * emite NFS-e e não quer as ocorrências da SEFAZ.
 */
export function renderNfseFeed(file: NfseFileDTO, siteUrl: string): string {
  const items = nfseFeedItems(file, siteUrl)
    .sort((a, b) => b.at - a.at)
    .slice(0, FEED_MAX_ITEMS);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(NFSE_FEED_TITLE)}</title>`,
    `    <link>${escapeXml(`${siteUrl}${pagePath(NFSE)}`)}</link>`,
    `    <atom:link href="${escapeXml(`${siteUrl}${NFSE_FEED_PATH}`)}" rel="self" type="application/rss+xml" />`,
    `    <description>${escapeXml('Quedas da emissão (Sefin Nacional) e da consulta (ADN) da NFS-e Nacional nos últimos 7 dias.')}</description>`,
    '    <language>pt-BR</language>',
    `    <lastBuildDate>${new Date(Date.parse(file.measuredAt)).toUTCString()}</lastBuildDate>`,
    '    <ttl>5</ttl>',
    ...items.map((i) => i.xml),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}

/**
 * As ocorrências dos últimos 7 dias como itens de RSS, de uma UF ou de um documento.
 *
 * Saem do arquivo de ocorrências, que nunca reescreve um começo: o `guid` leva esse começo,
 * e o leitor de RSS recebe de novo, como item novo, a ocorrência que mudar de `guid`. Pelo
 * mesmo motivo, a que começou antes dos 7 dias entra inteira, e o corte vem depois da
 * junção: sem o estado que caiu primeiro, a ocorrência do SVRS ganharia outro começo.
 */
export function incidentFeedItems(
  archive: IncidentArchiveDTO,
  now: number,
  siteUrl: string,
  uf?: UF,
  document?: string
): FeedItem[] {
  return incidentsFromArchive(archive, 0, uf)
    .filter(
      (incident) =>
        (incident.end ?? now) > now - FEED_WINDOW_MS &&
        (!document || incident.document === document)
    )
    .slice(0, FEED_MAX_ITEMS)
    .map((incident) => ({
      at: incident.start,
      xml: renderItem({
        title: incidentTitle(incident),
        link: incidentLink(incident, siteUrl, uf),
        guid: `${incident.document}:${incident.authorizer}:${new Date(incident.start).toISOString()}`,
        at: incident.start,
        description: incidentDescription(incident),
      }),
    }));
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
 * dias (`reports`), no dia 1 de cada mês, e traz as quedas da NFS-e Nacional
 * (`nfse`) junto com as da SEFAZ, na ordem de quando começaram.
 */
export function renderIncidentFeed(
  archive: IncidentArchiveDTO,
  now: number,
  siteUrl: string,
  uf?: UF,
  reports?: MonthlyReportsFileDTO,
  nfse?: NfseFileDTO | null
): string {
  const sefazItems = incidentFeedItems(archive, now, siteUrl, uf);
  const items = [...sefazItems, ...(uf ? [] : nfseFeedItems(nfse, siteUrl))]
    .sort((a, b) => b.at - a.at)
    .slice(0, FEED_MAX_ITEMS)
    .map((i) => i.xml);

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
