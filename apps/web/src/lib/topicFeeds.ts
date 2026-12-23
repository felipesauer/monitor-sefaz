import {
  CLASS_TRIB_NEWS_PREFIX,
  type HistoryFileDTO,
  type NewsItemDTO,
  type StatusSnapshotDTO,
} from '@monitor-sefaz/contracts';
import { bpeSchedule, isBpe, rolloutDate, type BpeNote } from './bpe.js';
import {
  escapeXml,
  FEED_MAX_ITEMS,
  formatFeedTime,
  incidentFeedItems,
  renderItem,
  type FeedItem,
} from './feed.js';
import { TOPIC_FEEDS } from './feedPaths.js';
import { formatNewsDate, NEWS_CATEGORY_LABEL, safeNewsLink } from './news.js';
import { BPE, NEWS, pagePath } from './pages.js';
import { dayKey } from './time.js';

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
  data: { status: StatusSnapshotDTO; history: HistoryFileDTO },
  news: readonly NewsItemDTO[],
  siteUrl: string
): { path: string; content: string }[] {
  const now = Date.parse(data.status.generatedAt);
  const ofBpe = news.filter(isBpe);
  const incidents = incidentFeedItems(data.history, data.status, siteUrl, undefined, 'BPe');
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
  ];
}
