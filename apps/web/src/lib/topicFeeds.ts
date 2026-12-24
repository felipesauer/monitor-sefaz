import type { IncidentArchiveDTO, NewsItemDTO } from '@monitor-sefaz/contracts';
import { CLASS_TRIB_NEWS_PREFIX } from '@monitor-sefaz/contracts/lite';
import {
  AGENDA_KIND_LABEL,
  agendaDateLabel,
  agendaNotes,
  noteEntries,
  olderDateTag,
  olderDateText,
  partsText,
} from './agenda.js';
import { bpeSchedule, isBpe, rolloutDate, type BpeNote } from './bpe.js';
import {
  FEED_MAX_ITEMS,
  formatFeedTime,
  incidentFeedItems,
  renderItem,
  type FeedItem,
} from './feed.js';
import { TOPIC_FEEDS } from './feedPaths.js';
import { formatNewsDate, NEWS_CATEGORY_LABEL, safeNewsLink } from './news.js';
import { AGENDA, BPE, NEWS, pagePath } from './pages.js';
import { dayKey } from './time.js';
import { escapeXml } from './xml.js';

const bpe = pagePath(BPE);

/**
 * A hora do item é a de quando a coleta viu a publicação, e não o dia em que o
 * portal diz que publicou: o Slack só mostra o que é mais novo que o último item
 * lido, e uma NT que aparece com data de ontem ficaria de fora.
 */
function newsItems(items: readonly NewsItemDTO[], siteUrl: string, page: string): FeedItem[] {
  return items.map((item) => {
    const at = Date.parse(item.firstSeenAt);
    const production = item.rollout?.at(-1)?.production;
    const description = [
      `${NEWS_CATEGORY_LABEL[item.category].one}, ${item.source}.`,
      item.publishedAt ? `Publicação: ${formatNewsDate(item.publishedAt)}.` : '',
      production ? `Produção: ${production}.` : '',
      item.summary ?? '',
    ];
    return {
      at,
      xml: renderItem({
        title: item.title,
        link: safeNewsLink(item.link) ?? `${siteUrl}${page}`,
        guid: item.id,
        at,
        description: description.filter(Boolean).join(' '),
      }),
    };
  });
}

/**
 * Dois itens por Nota Técnica: um quando a data de produção é publicada (ou
 * muda, porque a data faz parte do `guid`) e outro no dia em que ela chega.
 */
function productionItems(notes: readonly BpeNote[], siteUrl: string, now: number): FeedItem[] {
  return notes.flatMap(({ item, number, version, current }) => {
    const production = current.production;
    if (!production) return [];
    const link = safeNewsLink(item.link) ?? `${siteUrl}${bpe}`;
    const name = `BP-e: NT ${number} v${version}`;
    const guid = `bpe-producao:${number}:${version}:${production}`;
    const seen = Date.parse(item.firstSeenAt);
    const date = rolloutDate(production);
    const day = date?.length === 10 ? Date.parse(`${date}T08:00:00-03:00`) : NaN;
    const description = `Homologação: ${current.homologation ?? 'sem data'}. Produção: ${production}. Datas previstas na própria Nota Técnica; o portal pode adiar por aviso.`;
    return [
      {
        at: seen,
        xml: renderItem({
          title: `${name}, produção prevista: ${production}`,
          link,
          guid,
          at: seen,
          description,
        }),
      },
      ...(day <= now && day > seen
        ? [
            {
              at: day,
              xml: renderItem({
                title: `${name}: data de produção prevista para hoje`,
                link,
                guid: `${guid}:dia`,
                at: day,
                description,
              }),
            },
          ]
        : []),
    ];
  });
}

const DAY_MS = 86_400_000;

/**
 * A NT lida logo depois de publicada entra com a hora da leitura, que é quando a data
 * apareceu; a lida na carga inicial, com a de quando foi vista, para o leitor de RSS não
 * receber de uma vez o que é antigo.
 */
const FRESH_MS = 7 * DAY_MS;

function agendaItems(news: readonly NewsItemDTO[], siteUrl: string, now: number): FeedItem[] {
  const page = `${siteUrl}${pagePath(AGENDA)}`;
  const today = dayKey(now);
  const dates = agendaNotes(news).flatMap((note) => {
    const firstSeen = Date.parse(note.item.firstSeenAt);
    const read = Date.parse(note.item.rolloutReadAt ?? '');
    const seen = read - firstSeen <= FRESH_MS ? Math.max(read, firstSeen) : firstSeen;
    const link = safeNewsLink(note.item.link) ?? page;
    return noteEntries(note).flatMap((entry) => {
      const { kind, date, parts, older } = entry;
      const day = date.length === 10 ? Date.parse(`${date}T08:00:00-03:00`) : NaN;
      const title = `${note.name}, ${AGENDA_KIND_LABEL[kind].toLowerCase()}`;
      const tag = older ? olderDateTag(entry) : '';
      // Sem a versão: a NT republicada com a mesma data não é uma mudança de data.
      const guid = `agenda:${note.key}:${kind}:${date}`;
      const description = [
        `${partsText(parts)}.`,
        ...(older ? [olderDateText(entry)] : []),
        'Data prevista na própria Nota Técnica.',
        note.notice
          ? `Há um aviso posterior do portal sobre as datas desta NT: ${note.notice.title} (${note.notice.link ?? page}).`
          : 'O portal pode adiar por aviso.',
      ].join(' ');
      const item = (at: number, text: string, id: string): FeedItem => ({
        at,
        xml: renderItem({ title: text, link, guid: id, at, description }),
      });
      return [
        // A data que já tinha passado quando a NT foi vista não é novidade.
        ...(date >= dayKey(firstSeen).slice(0, date.length)
          ? [item(seen, `${title}: ${agendaDateLabel(entry)}${tag}`, guid)]
          : []),
        ...(date <= today && day <= now && day > seen
          ? [item(day, `${title}: data prevista para hoje${tag}`, `${guid}:dia`)]
          : []),
      ];
    });
  });
  const notices = news
    .filter((i) => i.dateNotice?.length)
    .map((i) => {
      const firstSeen = Date.parse(i.firstSeenAt);
      const published = Date.parse(`${i.publishedAt ?? ''}T12:00:00-03:00`);
      const at = firstSeen - published > FRESH_MS ? published : firstSeen;
      return {
        at,
        xml: renderItem({
          title: `Aviso do portal sobre datas: ${i.title}`,
          link: safeNewsLink(i.link) ?? page,
          guid: `agenda:aviso:${i.id}`,
          at,
          description: i.summary ?? i.title,
        }),
      };
    });
  return [...dates, ...notices];
}

function renderChannel(
  feed: { path: string; title: string },
  page: string,
  items: readonly FeedItem[],
  siteUrl: string,
  now: number
): { path: string; content: string } {
  return {
    path: feed.path,
    content: [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
      '  <channel>',
      `    <title>${escapeXml(feed.title)}</title>`,
      `    <link>${escapeXml(`${siteUrl}${page}`)}</link>`,
      `    <atom:link href="${escapeXml(`${siteUrl}${feed.path}`)}" rel="self" type="application/rss+xml" />`,
      `    <description>${escapeXml(`${feed.title}. Atualizado em ${formatFeedTime(now)}.`)}</description>`,
      '    <language>pt-BR</language>',
      `    <lastBuildDate>${new Date(now).toUTCString()}</lastBuildDate>`,
      '    <ttl>5</ttl>',
      ...[...items]
        .sort((a, b) => b.at - a.at)
        .slice(0, FEED_MAX_ITEMS)
        .map((i) => i.xml),
      '  </channel>',
      '</rss>',
      '',
    ].join('\n'),
  };
}

export function renderTopicFeeds(
  archive: IncidentArchiveDTO,
  now: number,
  news: readonly NewsItemDTO[],
  siteUrl: string
): { path: string; content: string }[] {
  const ofBpe = news.filter(isBpe);
  const incidents = incidentFeedItems(archive, now, siteUrl, undefined, 'BPe');
  const publications = newsItems(ofBpe, siteUrl, bpe);
  const production = productionItems(bpeSchedule(ofBpe, dayKey(now)), siteUrl, now);
  const taxReform = newsItems(
    ofBpe.filter((i) => i.taxReform),
    siteUrl,
    bpe
  );
  const notes = newsItems(
    news.filter((i) => i.category === 'technical-note'),
    siteUrl,
    pagePath(NEWS)
  );
  const classTrib = newsItems(
    news.filter((i) => i.id.startsWith(CLASS_TRIB_NEWS_PREFIX)),
    siteUrl,
    pagePath(NEWS)
  );
  const channel = (feed: { path: string; title: string }, items: FeedItem[], page = bpe) =>
    renderChannel(feed, page, items, siteUrl, now);
  return [
    channel(TOPIC_FEEDS.bpe, [...incidents, ...publications, ...production]),
    channel(TOPIC_FEEDS.bpeIncidents, incidents),
    channel(TOPIC_FEEDS.bpeProduction, production),
    channel(TOPIC_FEEDS.bpeTaxReform, taxReform),
    channel(TOPIC_FEEDS.bpePublications, publications),
    channel(TOPIC_FEEDS.technicalNotes, notes, pagePath(NEWS)),
    channel(TOPIC_FEEDS.classTrib, classTrib, pagePath(NEWS)),
    channel(TOPIC_FEEDS.agenda, agendaItems(news, siteUrl, now), pagePath(AGENDA)),
  ];
}
