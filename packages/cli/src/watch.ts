import { formatOverview, formatUf, updatedAt } from './format.js';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, hasProblem, scopeOf, type RunIO } from './run.js';
import { STATE_LABEL, docLabel, fetchStatus } from './status.js';
import type { ServiceStatus, StatusSnapshot } from './status.js';

/** Leituras seguidas que podem falhar antes de o `watch` desistir com código 1. */
export const WATCH_MAX_FAILURES = 3;

export interface WatchOptions {
  url: string;
  uf?: string;
  doc?: string;
  intervalS: number;
  /** `false`: vigia até algo sair do normal. `true`: espera tudo voltar ao normal. */
  untilOk: boolean;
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
    lines.push(`${name(s)}: ${STATE_LABEL[old.state]} → ${STATE_LABEL[s.state]}${detail}`);
  }
  return lines;
}

function board(snapshot: StatusSnapshot, scope: ServiceStatus[], opts: WatchOptions, io: RunIO) {
  const view = { ...snapshot, services: scope };
  const color = { color: io.color };
  return opts.uf ? formatUf(view, opts.uf, color) : formatOverview(view, color);
}

/**
 * Lê o status de novo a cada `intervalS` segundos. Sem `--until-ok`, termina
 * com 2 assim que algum serviço do escopo sai do normal (ou já na primeira
 * leitura, se já estiver fora); com `--until-ok`, termina com 0 quando tudo
 * volta ao normal. A cada leitura nova, imprime só o que mudou. `--max-wait`
 * encerra a espera: 0 se nada caiu, 2 se ainda não voltou. Leituras que falham
 * vão para o stderr; depois de `WATCH_MAX_FAILURES` seguidas, sai com 1.
 */
export async function watch(opts: WatchOptions, io: RunIO): Promise<number> {
  const sleep = io.sleep ?? defaultSleep;
  const now = io.now ?? Date.now;
  const deadline = opts.maxWaitMin === undefined ? null : now() + opts.maxWaitMin * 60_000;
  const target = opts.doc ? ` ${docLabel(opts.doc)}` : '';
  const where = opts.uf ? `SEFAZ-${opts.uf}${target}` : `todas as UFs${target}`;
  io.stderr(
    opts.untilOk
      ? `Esperando ${where} voltar ao normal, lendo a cada ${opts.intervalS} s.`
      : `Vigiando ${where}, lendo a cada ${opts.intervalS} s. Sai com 2 se algo sair do normal.`
  );

  let last: { snapshot: StatusSnapshot; scope: ServiceStatus[] } | null = null;
  let failures = 0;
  for (;;) {
    try {
      const snapshot = await fetchStatus(opts.url, io.fetch);
      failures = 0;
      const scope = scopeOf(snapshot, opts.uf, opts.doc);
      if (!last) {
        io.stdout(board(snapshot, scope, opts, io));
      } else if (snapshot.generatedAt !== last.snapshot.generatedAt) {
        const stamp = updatedAt(snapshot.generatedAt);
        for (const line of describeChanges(last.scope, scope)) {
          io.stdout(stamp ? `${line} · ${stamp}` : line);
        }
      }
      last = { snapshot, scope };
      const problem = hasProblem(scope);
      if (!opts.untilOk && problem) return EXIT_PROBLEM;
      if (opts.untilOk && !problem) {
        io.stdout(`${where}: tudo normal.`);
        return EXIT_OK;
      }
    } catch (err) {
      failures += 1;
      io.stderr(
        `Não foi possível ler o status (${failures}/${WATCH_MAX_FAILURES}): ${err instanceof Error ? err.message : String(err)}`
      );
      if (failures >= WATCH_MAX_FAILURES) return EXIT_ERROR;
    }
    if (deadline !== null && now() + opts.intervalS * 1000 > deadline) {
      io.stderr(`Tempo de espera (${opts.maxWaitMin} min) esgotado.`);
      return opts.untilOk ? EXIT_PROBLEM : EXIT_OK;
    }
    await sleep(opts.intervalS * 1000);
  }
}
