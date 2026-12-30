import { isRecord, loadStateFile } from './stateFile.js';

/**
 * Há quanto tempo cada fonte de notícias falha, e o que fazer com a issue que avisa. A falha
 * de uma fonte só saía no log: a do Comitê Gestor do IBS ficou dias parada sem ninguém ver.
 */

/** O arquivo de estado, na pasta de dados: ela viaja entre as coletas pelo cache do Actions. */
export const NEWS_SOURCE_HEALTH_FILE = 'news-sources.json';

/** Uma leitura boa zera a conta, então a falha de algumas rodadas nunca chega aqui. */
export const SOURCE_STOPPED_AFTER_MS = 24 * 60 * 60_000;

/**
 * Tentativas perdidas antes de avisar. Só o tempo não basta: com a coleta parada por um dia,
 * duas falhas soltas, uma antes e outra depois, pareceriam 24 horas de fonte quebrada.
 */
export const SOURCE_STOPPED_AFTER_FAILURES = 10;

export interface FailingSource {
  /** ISO 8601 da primeira falha desde a última leitura boa. */
  readonly since: string;
  readonly failures: number;
  /** O motivo da falha mais nova. */
  readonly error: string;
}

/** As fontes que estão falhando, pelo nome (`NewsSource.name`). A que foi lida não aparece. */
export type SourceHealth = Readonly<Record<string, FailingSource>>;

export const loadSourceHealth = (path: string): SourceHealth =>
  loadStateFile<SourceHealth>(
    path,
    () => ({}),
    (raw) =>
      Object.fromEntries(
        Object.entries(raw).flatMap(([name, value]) => {
          if (!isRecord(value)) return [];
          const { since, failures, error } = value;
          return typeof since === 'string' &&
            Number.isFinite(Date.parse(since)) &&
            typeof failures === 'number' &&
            typeof error === 'string'
            ? [[name, { since, failures, error }]]
            : [];
        })
      )
  );

/**
 * O estado depois de uma busca. `tried` são as fontes pedidas nela: as outras ficam como
 * estavam. Uma fonte que saiu de `known` (a lista do código) sai daqui também.
 */
export function nextSourceHealth(
  health: SourceHealth,
  tried: readonly string[],
  failures: readonly { readonly source: string; readonly error: string }[],
  known: readonly string[],
  now: string
): SourceHealth {
  const next: Record<string, FailingSource> = {};
  for (const name of known) {
    const before = health[name];
    const failure = failures.find((f) => f.source === name);
    if (failure) {
      next[name] = {
        since: before?.since ?? now,
        failures: (before?.failures ?? 0) + 1,
        error: failure.error,
      };
    } else if (before && !tried.includes(name)) {
      next[name] = before;
    }
  }
  return next;
}

export function stoppedSources(health: SourceHealth, now: number): string[] {
  return Object.keys(health)
    .filter(
      (name) =>
        now - Date.parse(health[name]!.since) >= SOURCE_STOPPED_AFTER_MS &&
        health[name]!.failures >= SOURCE_STOPPED_AFTER_FAILURES
    )
    .sort();
}

export interface SourceIssuePlan {
  readonly action: 'none' | 'open' | 'update' | 'close';
  readonly title: string;
  readonly body: string;
  readonly comment: string;
}

const NONE: SourceIssuePlan = { action: 'none', title: '', body: '', comment: '' };

const brasilia = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Sao_Paulo',
});

/** O motivo vem de fora (o erro do site): vai como código, numa linha e sem fechar a crase. */
const asCode = (text: string): string =>
  `\`${text
    .replace(/[\p{Cc}\p{Cf}\s`]+/gu, ' ')
    .trim()
    .slice(0, 200)}\``;

const names = (list: readonly string[]): string => list.map((name) => `\`${name}\``).join(', ');

/** Numa linha só dela: o motivo da falha, que fica no meio de um item, não se passa por ela. */
const MARKER = /^<!-- fontes: ([\w-]+(?:,[\w-]+)*) -->\r?$/m;

/**
 * Decide a ação e monta os textos. A lista de fontes fica num comentário do corpo da issue:
 * enquanto ela não muda, nada é escrito, porque a coleta passa aqui a cada 5 minutos.
 *
 * @param health `null` sem o arquivo de estado: não dá para dizer que a fonte voltou.
 * @param openIssueBody corpo da issue aberta; `null` quando não há nenhuma.
 */
export function planSourceIssue(
  health: SourceHealth | null,
  openIssueBody: string | null,
  now: number
): SourceIssuePlan {
  if (health === null) return NONE;
  const stopped = stoppedSources(health, now);
  if (stopped.length === 0) {
    return openIssueBody === null
      ? NONE
      : { ...NONE, action: 'close', comment: 'As fontes desta lista voltaram a ser lidas.\n' };
  }
  const listed = MARKER.exec(openIssueBody ?? '')?.[1]?.split(',') ?? [];
  if (openIssueBody !== null && listed.join() === stopped.join()) return NONE;

  const added = stopped.filter((name) => !listed.includes(name));
  const back = listed.filter((name) => !stopped.includes(name));
  const title =
    stopped.length === 1
      ? `Fonte de notícias parada: ${stopped[0]}`
      : `${stopped.length} fontes de notícias paradas`;
  const body = [
    'A coleta não consegue ler, há mais de um dia:',
    '',
    ...stopped.map((name) => {
      const { since, error } = health[name]!;
      return `- \`${name}\`, desde ${brasilia.format(new Date(since))} (Brasília): ${asCode(error)}`;
    }),
    '',
    'O que já estava no feed continua lá; o que essas fontes publicarem não entra.',
    '',
    '## O que fazer',
    '',
    '1. Abra o endereço da fonte, em `apps/collector/src/newsSources.ts`, e veja se a página mudou.',
    '2. Ajuste o endereço ou o leitor dela, com a resposta atual no teste.',
    '',
    'A coleta atualiza este texto quando a lista muda e fecha a issue sozinha quando todas ' +
      'voltarem a ser lidas.',
    '',
    `<!-- fontes: ${stopped.join(',')} -->`,
    '',
  ].join('\n');
  const comment = [
    ...(added.length > 0 ? [`Também parou: ${names(added)}.`] : []),
    ...(back.length > 0 ? [`Voltou a ser lida: ${names(back)}.`] : []),
  ].join('\n');
  return openIssueBody === null
    ? { action: 'open', title, body, comment: '' }
    : { action: 'update', title, body, comment: `${comment}\n` };
}
