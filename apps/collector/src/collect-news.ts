import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHttpTechnicalNotesFetcher } from '@monitor-sefaz/core';
import {
  newsFileSchema,
  technicalNotesFileSchema,
  type NewsFileDTO,
  type TechnicalNotesFileDTO,
} from '@monitor-sefaz/contracts';
import {
  DEFAULT_NEWS_REFRESH_MS,
  reconcileNews,
  publicationEvents,
  shouldRefreshNews,
  technicalNotesToNews,
} from './news.js';
import { fetchNewsSources } from './newsSources.js';
import { Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';

/** Minutos entre duas atualizações do feed; ajustável por env. */
const REFRESH_MS =
  Number(process.env.NEWS_REFRESH_MINUTES ?? DEFAULT_NEWS_REFRESH_MS / 60_000) * 60_000;

function loadNews(path: string): NewsFileDTO {
  const empty = { updatedAt: new Date(0).toISOString(), items: [] };
  if (!existsSync(path)) return empty;
  try {
    return newsFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return empty;
  }
}

function loadTechnicalNotes(path: string): TechnicalNotesFileDTO {
  const empty = { updatedAt: new Date(0).toISOString(), notes: [] };
  if (!existsSync(path)) return empty;
  try {
    return technicalNotesFileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return empty;
  }
}

/**
 * Atualiza o `news.json` da aba de notícias. Roda no `collect.yml` depois da
 * coleta de status, na mesma pasta de dados: o feed viaja com os outros JSONs
 * pelo cache do Actions e é publicado no Pages junto com eles. Nem o Worker nem
 * o navegador buscam nada nas fontes.
 *
 * Tolerante a falha: uma fonte fora do ar só fica de fora desta rodada, e o
 * feed mantém o que já tinha dela.
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  const path = join(dataDir, 'news.json');
  const known = loadNews(path);
  const now = new Date();

  if (!shouldRefreshNews(known.updatedAt, now.getTime(), REFRESH_MS)) {
    console.log(`Notícias: feed de ${known.updatedAt} ainda vale; nada a buscar.`);
    return;
  }

  const notes = loadTechnicalNotes(join(dataDir, 'technical-notes.json'));
  const { candidates, failures } = await fetchNewsSources(createHttpTechnicalNotesFetcher());
  for (const f of failures) {
    console.warn(`Notícias: fonte ${f.source} falhou (${f.error})`);
  }

  const file = reconcileNews(
    known,
    [...technicalNotesToNews(notes.notes), ...candidates],
    now.toISOString()
  );
  writeFileSync(path, JSON.stringify(file, null, 2));
  const fresh = file.items.filter((item) => item.firstSeenAt === file.updatedAt).length;
  console.log(`Notícias: ${file.items.length} publicações no feed (${fresh} novas) → ${path}`);
  await notifyPublications(known, file);
}

/**
 * Avisa os Ajustes SINIEF e Informes Técnicos novos pelos canais do notifier
 * (as mesmas variáveis NOTIFY_* da coleta). Sem nenhum canal, é no-op. Roda
 * depois de gravar o feed: uma falha de entrega não segura nada.
 */
async function notifyPublications(known: NewsFileDTO, file: NewsFileDTO): Promise<void> {
  const { events, skipped } = publicationEvents(known, file);
  for (const s of skipped) console.log(`Notícias: aviso de ${s.category} pulado (${s.reason}).`);
  const notifier = new Notifier(parseNotifierConfig(process.env));
  if (!notifier.enabled || events.length === 0) return;
  try {
    const { sent, failed } = await notifier.notify(events);
    console.log(`Notícias: ${events.length} avisos, ${sent} entregues, ${failed} falharam`);
  } catch (err) {
    console.warn(`Notícias: avisos falharam (${err instanceof Error ? err.message : String(err)})`);
  }
}

main().catch((err: unknown) => {
  console.warn(`Notícias: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
