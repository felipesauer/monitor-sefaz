import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHttpTechnicalNotesFetcher, PROJECT_USER_AGENT } from '@monitor-sefaz/core';
import {
  MAINTENANCE_FILE,
  MAINTENANCE_STATE_FILE,
  NOTICE_PAGES,
  applyReadings,
  calendarChanges,
  loadMaintenanceState,
  maintenanceFile,
  readNoticePage,
  type MaintenanceState,
  type PageReading,
} from './maintenance.js';
import { maintenanceEvents } from './maintenanceEvents.js';
import { addPending } from './notifierState.js';
import { nextRetryState, planNewsFetch } from './newsRetry.js';
import { SVRS_CALENDAR_FILE, siteUrlFromRepository, svrsMaintenanceIcs } from './svrsCalendar.js';
import { describeFailures, Notifier, parseNotifierConfig } from '@monitor-sefaz/notifier';

const REFRESH_MS = 60 * 60_000;

/**
 * Lê os avisos do SVRS e grava o `maintenance.json` e o calendário. Roda no
 * `collect.yml` depois da coleta de status, na mesma pasta de dados. Uma página que
 * falha é pedida de novo nas rodadas seguintes (`newsRetry.ts`), e até lá vale a última
 * leitura dela. O que mudou na agenda de paradas vira aviso (`maintenanceEvents.ts`).
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  mkdirSync(dataDir, { recursive: true });
  const statePath = join(dataDir, MAINTENANCE_STATE_FILE);
  const state = loadMaintenanceState(statePath);
  const now = Date.now();

  const plan = planNewsFetch(state.checkedAt, now, REFRESH_MS, state.retry);
  if (plan === 'none') {
    console.log(`Paradas: leitura de ${state.checkedAt} ainda vale; nada a buscar.`);
    return;
  }
  const pages =
    plan === 'all' ? NOTICE_PAGES : NOTICE_PAGES.filter((p) => plan.only.includes(p.document));

  const fetchPage = createHttpTechnicalNotesFetcher(undefined, PROJECT_USER_AGENT);
  const readings: Record<string, PageReading> = {};
  const failed: string[] = [];
  await Promise.all(
    pages.map(async (page) => {
      try {
        readings[page.document] = readNoticePage(await fetchPage(page.url), page, now);
      } catch (err) {
        failed.push(page.document);
        const reason = err instanceof Error ? err.message : String(err);
        console.warn(`Paradas: página de ${page.document} falhou (${reason})`);
      }
    })
  );

  const read = Object.values(readings);
  if (read.length > 0 && read.every((page) => page.window === null)) {
    console.warn('Paradas: nenhuma página lida trouxe o quadro da janela de manutenção.');
  }
  const next = {
    ...applyReadings(state, readings, now),
    checkedAt: plan === 'all' ? new Date(now).toISOString() : state.checkedAt,
    retry: nextRetryState(plan, state.retry, failed),
  };
  writeFileSync(statePath, JSON.stringify(next));
  if (read.length === 0) return;

  const file = maintenanceFile(next, now);
  writeFileSync(join(dataDir, MAINTENANCE_FILE), JSON.stringify(file, null, 2));
  writeFileSync(
    join(dataDir, SVRS_CALENDAR_FILE),
    svrsMaintenanceIcs(
      siteUrlFromRepository(process.env.GITHUB_REPOSITORY),
      calendarChanges(next, now)
    )
  );
  console.log(
    `Paradas: ${read.length} páginas lidas, ${file.outages.length} paradas com data, ` +
      `${file.notices.length} avisos sem data, quadro: ${file.window?.text ?? 'sem leitura'}`
  );
  await notifyOutages(state, next, now, join(dataDir, 'notifier-state.json'));
}

/**
 * Avisa as paradas novas, as que mudaram de horário e as que saíram da agenda pelos canais
 * do notifier (as mesmas variáveis NOTIFY_* da coleta). Sem nenhum canal, é no-op. Roda
 * depois de gravar o estado: uma falha de entrega não segura nada. O que não chegou a um
 * canal fica em `statePath`, e a próxima coleta de status tenta de novo.
 */
async function notifyOutages(
  before: MaintenanceState,
  after: MaintenanceState,
  now: number,
  statePath: string
): Promise<void> {
  const { events, seeded } = maintenanceEvents(before, after, now);
  if (seeded) console.log('Paradas: primeira leitura, só guarda a agenda; nenhum aviso.');
  const notifier = new Notifier(parseNotifierConfig(process.env));
  if (!notifier.enabled || events.length === 0) return;
  try {
    const result = await notifier.notify(events);
    addPending(statePath, result.undelivered ?? []);
    console.log(
      `Paradas: ${events.length} avisos, ${result.sent} entregues, ${result.failed} falharam`
    );
    for (const f of describeFailures(result)) console.warn(`Paradas: aviso não entregue: ${f}`);
  } catch (err) {
    console.warn(`Paradas: avisos falharam (${err instanceof Error ? err.message : String(err)})`);
  }
}

main().catch((err: unknown) => {
  console.warn(`Paradas: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
