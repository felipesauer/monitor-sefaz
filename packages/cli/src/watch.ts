import { formatStatus, staleNote, updatedAt } from './format.js';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, hasProblem, scopeOf, type RunIO } from './run.js';
import { docLabel, fetchStatus, filterList, isStale, lacksReading, stateText } from './status.js';
import type { Filter, ServiceStatus } from './status.js';

/** Leituras seguidas que podem falhar antes de o `watch` desistir com código 1. */
export const WATCH_MAX_FAILURES = 3;

export interface WatchOptions {
  url: string;
  /** Uma UF, várias, ou todas. */
  uf?: Filter;
  /** Um documento, vários, ou todos. */
  doc?: Filter;
  intervalS: number;
  /** `false`: vigia até algo sair do normal. `true`: espera tudo voltar ao normal. */
  untilOk: boolean;
  /** A contingência conta como no ar. */
  acceptContingency?: boolean;
  /** Em minutos; ausente = sem limite. */
  maxWaitMin?: number;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function key(s: ServiceStatus): string {
  return `${s.document}:${s.uf}`;
}

function name(s: ServiceStatus): string {
  return `SEFAZ-${s.uf} ${docLabel(s.document)}`;
}

/** Uma linha por serviço que mudou de estado entre duas leituras. */
export function describeChanges(
  before: readonly ServiceStatus[],
  after: readonly ServiceStatus[]
): string[] {
  const previous = new Map(before.map((s) => [key(s), s]));
  const lines: string[] = [];
  for (const s of after) {
    const old = previous.get(key(s));
    if (!old || old.state === s.state) continue;
    const detail = s.state === 'OPERATIONAL' || s.cStat === null ? '' : ` (cStat ${s.cStat})`;
    lines.push(`${name(s)}: ${stateText(old)} → ${stateText(s)}${detail}`);
  }
  return lines;
}

/** "SP, MG e RJ". */
function listText(items: readonly string[]): string {
  return items.length < 2
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

/** O que está sendo vigiado: "SEFAZ-MT NF-e", "SEFAZ-SP e SEFAZ-MG (NF-e e CT-e)". */
function targetText(ufs: readonly string[], docs: readonly string[]): string {
  const where = ufs.length ? listText(ufs.map((uf) => `SEFAZ-${uf}`)) : 'todas as UFs';
  if (!docs.length) return where;
  const what = listText(docs.map(docLabel));
  return ufs.length > 1 || docs.length > 1 ? `${where} (${what})` : `${where} ${what}`;
}

/** A leitura com os serviços que já apareceram e sumiram dela, que passam a "Sem dados". */
function withVanished(
  seen: ReadonlyMap<string, ServiceStatus>,
  read: readonly ServiceStatus[]
): ServiceStatus[] {
  const present = new Set(read.map(key));
  const vanished = [...seen.values()].filter((s) => !present.has(key(s)));
  return [
    ...read,
    ...vanished.map((s): ServiceStatus => ({ ...s, state: 'ERROR', cStat: null, xMotivo: null })),
  ];
}

/**
 * Lê o status de novo a cada `intervalS` segundos. Sem `--until-ok`, termina
 * com 2 assim que algum serviço do escopo sai do normal, fica sem leitura ou a
 * coleta para (leitura velha, com aviso dizendo que não é queda confirmada da
 * SEFAZ) — ou já na primeira leitura, se for o caso. Com `--until-ok`, termina
 * com 0 quando tudo volta ao normal, numa leitura recente e com todos os
 * serviços que já viu. A cada leitura nova, imprime só o que mudou. `--max-wait`
 * encerra a espera, depois de uma última leitura no fim do prazo: 0 se nada
 * caiu, 2 se ainda não voltou ou se a coleta parou. Leituras que falham vão
 * para o stderr; depois de `WATCH_MAX_FAILURES` seguidas, ou se nenhuma deu
 * certo até o prazo, sai com 1. Com `acceptContingency`, a contingência não é problema.
 */
export async function watch(opts: WatchOptions, io: RunIO): Promise<number> {
  const sleep = io.sleep ?? defaultSleep;
  const now = io.now ?? Date.now;
  const deadline = opts.maxWaitMin === undefined ? null : now() + opts.maxWaitMin * 60_000;
  const ufs = filterList(opts.uf);
  const where = targetText(ufs, filterList(opts.doc));
  io.stderr(
    opts.untilOk
      ? `Esperando ${where} ${ufs.length === 1 ? 'voltar' : 'voltarem'} ao normal, lendo a cada ${opts.intervalS} s.`
      : `Vigiando ${where}, lendo a cada ${opts.intervalS} s. Sai com 2 se algo sair do normal.`
  );

  const seen = new Map<string, ServiceStatus>();
  let last: { generatedAt: string; scope: ServiceStatus[] } | null = null;
  let warnedStale = false;
  let failures = 0;
  for (;;) {
    try {
      const snapshot = await fetchStatus(opts.url, io.fetch);
      failures = 0;
      const { generatedAt } = snapshot;
      const read = scopeOf(snapshot, opts.uf, opts.doc);
      const scope = withVanished(seen, read);
      for (const s of read) seen.set(key(s), s);
      const note = staleNote(generatedAt, now());
      if (!last) {
        io.stdout(formatStatus(snapshot, opts.uf, { color: io.color, doc: opts.doc, now: now() }));
      } else {
        if (generatedAt !== last.generatedAt) {
          const stamp = updatedAt(generatedAt);
          for (const line of describeChanges(last.scope, scope)) {
            io.stdout(stamp ? `${line} · ${stamp}` : line);
          }
        }
        if (note && !warnedStale) io.stderr(note);
      }
      warnedStale = note !== null;
      last = { generatedAt, scope };
      const problem =
        hasProblem(scope, opts.acceptContingency) || lacksReading(scope, opts.uf, opts.doc);
      if (!opts.untilOk && problem) return EXIT_PROBLEM;
      if (!opts.untilOk && note !== null) {
        const why = Number.isNaN(Date.parse(generatedAt)) ? 'leitura sem data' : 'leitura velha';
        io.stderr(
          `Saindo com código 2: a coleta parou (${why}), não é uma queda confirmada da SEFAZ.`
        );
        return EXIT_PROBLEM;
      }
      if (opts.untilOk && !problem && note === null) {
        const contingency = scope.some((s) => s.state === 'CONTINGENCY');
        io.stdout(`${where}: ${contingency ? 'no ar, com contingência' : 'tudo normal'}.`);
        return EXIT_OK;
      }
    } catch (err) {
      failures += 1;
      io.stderr(
        `Não foi possível ler o status (${failures}/${WATCH_MAX_FAILURES}): ${err instanceof Error ? err.message : String(err)}`
      );
      if (failures >= WATCH_MAX_FAILURES) return EXIT_ERROR;
    }
    const left = deadline === null ? Infinity : deadline - now();
    if (left <= 0) {
      io.stderr(`Tempo de espera (${opts.maxWaitMin} min) esgotado.`);
      if (!last) return EXIT_ERROR;
      return opts.untilOk || isStale(last.generatedAt, now()) ? EXIT_PROBLEM : EXIT_OK;
    }
    await sleep(Math.min(opts.intervalS * 1000, left));
  }
}
