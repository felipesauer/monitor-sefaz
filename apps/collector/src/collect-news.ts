import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  createHttpPdfFetcher,
  createHttpTechnicalNotesFetcher,
  PROJECT_USER_AGENT,
} from '@monitor-sefaz/core';
import {
  brasiliaDay,
  compareNewsItems,
  newsItemSchema,
  type NewsFileDTO,
  type NotificationEventDTO,
} from '@monitor-sefaz/contracts';
import { CGIBS_SITE } from './cgibs.js';
import { CLASS_TRIB_FILE, classTribNews, refreshClassTrib } from './classTrib.js';
import {
  DEFAULT_NEWS_REFRESH_MS,
  reconcileNews,
  publicationEvents,
  technicalNotesToNews,
} from './news.js';
import { planNoteReminders, sendNoteReminders } from './noteReminders.js';
import { addPending, loadNotifierState, saveNotifierState } from './notifierState.js';
import { NO_RETRY, nextRetryState, parseRetryState, planNewsFetch } from './newsRetry.js';
import { NEWS_SOURCE_HEALTH_FILE, loadSourceHealth, nextSourceHealth } from './newsSourceHealth.js';
import { CTE_PORTAL, NEWS_SOURCES, SVRS_PORTAL, fetchNewsSources } from './newsSources.js';
import {
  DEFAULT_PDF_COPY_LIMITS,
  loadPdfFailures,
  preferPdfCopy,
  syncPdfCopies,
} from './pdfCopies.js';
import { addRollouts } from './rollout.js';
import { stringOr, keepValid, loadStateFile } from './stateFile.js';
import { loadTechnicalNotes } from './technicalNotes.js';
import { envNumber } from './envNumber.js';
import { describeFailures, Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';

/** Minutos entre duas atualizações do feed; ajustável por env. */
const REFRESH_MS = envNumber('NEWS_REFRESH_MINUTES', DEFAULT_NEWS_REFRESH_MS / 60_000) * 60_000;

function loadNews(path: string): NewsFileDTO {
  const epoch = new Date(0).toISOString();
  return loadStateFile(
    path,
    () => ({ updatedAt: epoch, items: [] }),
    (raw, dropped) => {
      if (!Array.isArray(raw.items)) return null;
      const { valid: items, dropped: invalid } = keepValid(newsItemSchema, raw.items);
      dropped('publicação(ões)', invalid);
      return { updatedAt: stringOr(raw.updatedAt, epoch), items };
    }
  );
}

/**
 * Atualiza o `news.json` da aba de notícias. Roda no `collect.yml` depois da
 * coleta de status, na mesma pasta de dados: o feed viaja com os outros JSONs
 * pelo cache do Actions e é publicado no Pages junto com eles. Nem o Worker nem
 * o navegador buscam nada nas fontes.
 *
 * Tolerante a falha: uma fonte fora do ar só fica de fora desta rodada, e o
 * feed mantém o que já tinha dela. As rodadas seguintes tentam só as que faltaram
 * (`newsRetry.ts`).
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  const path = join(dataDir, 'news.json');
  const known = loadNews(path);
  const now = new Date();
  // Uma vez por dia, em paralelo com o resto e com prazo; nunca lança. O que mudou entra
  // no feed na atualização seguinte dele, que pode ser esta.
  const classTrib = refreshClassTrib(join(dataDir, CLASS_TRIB_FILE), now);

  const retryPath = join(dataDir, 'news-retry.json');
  const retry = existsSync(retryPath) ? parseRetryState(readFileSync(retryPath, 'utf8')) : NO_RETRY;
  const plan = planNewsFetch(known.updatedAt, now.getTime(), REFRESH_MS, retry);

  let file = known;
  if (plan === 'none') {
    console.log(`Notícias: feed de ${known.updatedAt} ainda vale; nada a buscar.`);
  } else {
    const sources =
      plan === 'all' ? NEWS_SOURCES : NEWS_SOURCES.filter((s) => plan.only.includes(s.name));
    if (plan !== 'all') {
      console.log(`Notícias: nova tentativa das fontes que falharam (${plan.only.join(', ')})`);
    }
    const portal = createHttpTechnicalNotesFetcher();
    const identified = createHttpTechnicalNotesFetcher(undefined, PROJECT_USER_AGENT);
    const notes = loadTechnicalNotes(join(dataDir, 'technical-notes.json'));
    const { candidates, failures } = await fetchNewsSources(
      (url) =>
        ([SVRS_PORTAL, CTE_PORTAL, CGIBS_SITE].some((site) => url.startsWith(site))
          ? identified
          : portal)(url),
      sources
    );
    for (const f of failures) {
      console.warn(`Notícias: fonte ${f.source} falhou (${f.error})`);
    }
    const nextRetry = nextRetryState(
      plan,
      retry,
      failures.map((f) => f.source)
    );
    writeFileSync(retryPath, JSON.stringify(nextRetry));
    // Desde quando cada uma falha: a que passa de um dia vira issue (`news-source-issue.ts`).
    const healthPath = join(dataDir, NEWS_SOURCE_HEALTH_FILE);
    const health = nextSourceHealth(
      loadSourceHealth(healthPath),
      sources.map((s) => s.name),
      failures,
      NEWS_SOURCES.map((s) => s.name),
      now.toISOString()
    );
    writeFileSync(healthPath, JSON.stringify(health));

    // Nova tentativa sem nenhuma resposta: o feed fica como estava, com a data da
    // última leitura, para a próxima atualização completa não atrasar.
    if (plan === 'all' || failures.length < sources.length) {
      file = reconcileNews(
        known,
        [
          ...technicalNotesToNews(notes.notes),
          ...classTribNews(await classTrib, now.getTime()),
          ...candidates,
        ],
        now.toISOString()
      );
      const fresh = file.items.filter((item) => item.firstSeenAt === file.updatedAt).length;
      console.log(`Notícias: ${file.items.length} publicações no feed (${fresh} novas)`);

      // Só junto com uma busca que respondeu: com o portal fora, a coleta de 5 em 5
      // minutos não fica insistindo nos mesmos PDFs.
      const rollouts = await addRollouts(
        file,
        preferPdfCopy(
          join(dataDir, 'pdf'),
          createHttpPdfFetcher(undefined, undefined, PROJECT_USER_AGENT)
        )
      );
      file = rollouts.feed;
      if (rollouts.added)
        console.log(`Notícias: cronograma lido de ${rollouts.added} Notas Técnicas`);
      for (const f of rollouts.failed) console.warn(`Notícias: cronograma não lido (${f})`);
    }
  }

  // Toda rodada, e não só quando o feed é atualizado: o que não baixou numa
  // rodada (limite por rodada, portal fora do ar) vem nas seguintes.
  const failuresPath = join(dataDir, 'pdf-failures.json');
  const copies = await syncPdfCopies(
    file,
    join(dataDir, 'pdf'),
    createHttpPdfFetcher(),
    DEFAULT_PDF_COPY_LIMITS,
    loadPdfFailures(failuresPath),
    now.toISOString()
  );
  writeFileSync(failuresPath, JSON.stringify(copies.failures));
  if (copies.added || copies.removed || copies.failed) {
    console.log(
      `Notícias: cópias de PDF, ${copies.added} novas, ${copies.removed} apagadas, ${copies.failed} falharam`
    );
  }
  // Reordena também fora da busca de hora em hora: um feed gravado com uma
  // regra de ordem antiga se corrige já na rodada seguinte.
  file = { ...copies.feed, items: [...copies.feed.items].sort(compareNewsItems) };

  const before = JSON.stringify(known, null, 2);
  const after = JSON.stringify(file, null, 2);
  if (after !== before) writeFileSync(path, after);
  const statePath = join(dataDir, 'notifier-state.json');
  if (file !== known && file.updatedAt !== known.updatedAt) {
    await notifyPublications(known, file, statePath);
  }
  // Toda rodada, e não só com o feed novo: o lembrete depende do dia, não da leitura.
  await remindNoteDates(file, statePath, now);
}

/**
 * Avisa os Ajustes SINIEF e Informes Técnicos novos pelos canais do notifier
 * (as mesmas variáveis NOTIFY_* da coleta). Sem nenhum canal, é no-op. Roda
 * depois de gravar o feed: uma falha de entrega não segura nada. O que não chegou a um canal
 * fica em `statePath`, e a próxima coleta de status tenta de novo.
 */
async function notifyPublications(
  known: NewsFileDTO,
  file: NewsFileDTO,
  statePath: string
): Promise<void> {
  const { events, skipped } = publicationEvents(known, file);
  for (const s of skipped) console.log(`Notícias: aviso de ${s.category} pulado (${s.reason}).`);
  const notifier = new Notifier(parseNotifierConfig(process.env));
  if (!notifier.enabled || events.length === 0) return;
  try {
    const result = await notifier.notify(events);
    addPending(statePath, result.undelivered ?? []);
    console.log(
      `Notícias: ${events.length} avisos, ${result.sent} entregues, ${result.failed} falharam`
    );
    for (const f of describeFailures(result)) console.warn(`Notícias: aviso não entregue: ${f}`);
  } catch (err) {
    console.warn(`Notícias: avisos falharam (${err instanceof Error ? err.message : String(err)})`);
  }
}

/**
 * Lembra as datas de homologação e de produção das Notas Técnicas, 7 e 1 dia antes
 * (`noteReminders.ts`), pelos mesmos canais. Cada lembrete sai uma vez: os já dados ficam no
 * `notifier-state.json`, e o canal que falhou entra na mesma fila de nova tentativa dos outros
 * avisos. Sem nenhum canal, é no-op.
 */
async function remindNoteDates(file: NewsFileDTO, statePath: string, now: Date): Promise<void> {
  const notifier = new Notifier(parseNotifierConfig(process.env));
  if (!notifier.enabled) return;
  try {
    const sent = loadNotifierState(statePath).noteReminders ?? {};
    const reminders = planNoteReminders(file.items, now.toISOString(), sent);
    let delivered = 0;
    let failed = 0;
    const notify = async (events: readonly NotificationEventDTO[]) => {
      const result = await notifier.notify(events);
      delivered += result.sent;
      failed += result.failed;
      for (const f of describeFailures(result))
        console.warn(`Notícias: lembrete não entregue: ${f}`);
      return result;
    };
    const next = await sendNoteReminders(notify, reminders, sent, brasiliaDay(now.getTime()));
    // Relido aqui: o passo dos avisos de publicação pode ter gravado a fila de nova tentativa.
    const state = loadNotifierState(statePath);
    if (JSON.stringify(next.sent) !== JSON.stringify(state.noteReminders ?? {})) {
      saveNotifierState(statePath, { ...state, noteReminders: next.sent });
    }
    addPending(statePath, next.pending);
    if (reminders.length > 0) {
      console.log(
        `Notícias: ${reminders.length} lembretes de Nota Técnica, ${delivered} entregues, ${failed} falharam`
      );
    }
  } catch (err) {
    console.warn(
      `Notícias: lembretes falharam (${err instanceof Error ? err.message : String(err)})`
    );
  }
}

main().catch((err: unknown) => {
  console.warn(`Notícias: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
