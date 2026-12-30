import { formatStatus, staleNote, updatedAt } from './format.js';
import {
  describeNfseChanges,
  fetchNfse,
  formatNfse,
  isNfseUp,
  nfseChanges,
  unreadNfse,
} from './nfse.js';
import type { NfseSnapshot } from './nfse.js';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, hasProblem, scopeOf, type RunIO } from './run.js';
import {
  docLabel,
  fetchStatus,
  filterList,
  isStale,
  lacksReading,
  stateText,
  unreadIn,
} from './status.js';
import type { Filter, ServiceStatus, State } from './status.js';

/** Leituras seguidas que podem falhar antes de o `watch` desistir com código 1. */
export const WATCH_MAX_FAILURES = 3;

export interface WatchOptions {
  url: string;
  /** Uma UF, várias, ou todas. */
  uf?: Filter;
  /** Um documento, vários, ou todos. */
  doc?: Filter;
  /** Vigia a NFS-e Nacional, em vez da SEFAZ. Ela não tem UF nem documento. */
  nfse?: boolean;
  intervalS: number;
  /** `false`: vigia até algo sair do normal. `true`: espera tudo voltar ao normal. */
  untilOk: boolean;
  /** A contingência conta como no ar. */
  acceptContingency?: boolean;
  /** Em minutos; ausente = sem limite. */
  maxWaitMin?: number;
  /** Um objeto JSON por linha no stdout (NDJSON): a primeira leitura e cada mudança. */
  json?: boolean;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function key(s: ServiceStatus): string {
  return `${s.document}:${s.uf}`;
}

function name(s: ServiceStatus): string {
  return `SEFAZ-${s.uf} ${docLabel(s.document)}`;
}

/** Um serviço que mudou de estado entre duas leituras. */
export interface ServiceChange {
  document: string;
  uf: string;
  from: State;
  to: State;
  cStat: number | null;
  xMotivo: string | null;
}

/** Os pares (antes, depois) dos serviços que mudaram de estado entre duas leituras. */
function changedPairs(
  before: readonly ServiceStatus[],
  after: readonly ServiceStatus[]
): [ServiceStatus, ServiceStatus][] {
  const previous = new Map(before.map((s) => [key(s), s]));
  return after.flatMap((s): [ServiceStatus, ServiceStatus][] => {
    const old = previous.get(key(s));
    return !old || old.state === s.state ? [] : [[old, s]];
  });
}

/** Os serviços que mudaram de estado entre duas leituras. */
export function serviceChanges(
  before: readonly ServiceStatus[],
  after: readonly ServiceStatus[]
): ServiceChange[] {
  return changedPairs(before, after).map(([old, { document, uf, state, cStat, xMotivo }]) => ({
    document,
    uf,
    from: old.state,
    to: state,
    cStat,
    xMotivo,
  }));
}

/** Uma linha por serviço que mudou de estado entre duas leituras. */
export function describeChanges(
  before: readonly ServiceStatus[],
  after: readonly ServiceStatus[]
): string[] {
  return changedPairs(before, after).map(([old, s]) => {
    const detail = s.state === 'OPERATIONAL' || s.cStat === null ? '' : ` (cStat ${s.cStat})`;
    return `${name(s)}: ${stateText(old)} → ${stateText(s)}${detail}`;
  });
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

/** Uma leitura já resumida ao que o laço precisa saber. */
interface Reading {
  generatedAt: string;
  /** Algo do pedido está fora do normal ou sem leitura. */
  problem: boolean;
  /** O fim da frase do `--until-ok`: "tudo normal". */
  okText: string;
  /** O que mudou desde a leitura anterior, uma linha por serviço. */
  changes: string[];
  board: () => string;
  /** As mesmas mudanças e a mesma leitura, para o `--json`. */
  changesJson: readonly object[];
  boardJson: () => object;
}

/** O que está sendo vigiado: a SEFAZ ou a NFS-e. */
interface Source {
  /** "SEFAZ-MT NF-e", "NFS-e Nacional". */
  where: string;
  plural: boolean;
  /** De quem seria a queda: "da SEFAZ". */
  owner: string;
  read: () => Promise<Reading>;
}

function sefazSource(opts: WatchOptions, io: RunIO, now: () => number): Source {
  const ufs = filterList(opts.uf);
  const seen = new Map<string, ServiceStatus>();
  let previous: ServiceStatus[] = [];
  return {
    where: targetText(ufs, filterList(opts.doc)),
    plural: ufs.length !== 1,
    owner: 'da SEFAZ',
    async read() {
      const snapshot = await fetchStatus(opts.url, io.fetch);
      const read = scopeOf(snapshot, opts.uf, opts.doc);
      const scope = withVanished(seen, read);
      for (const s of read) seen.set(key(s), s);
      const changes = describeChanges(previous, scope);
      const changesJson = serviceChanges(previous, scope);
      previous = scope;
      const contingency = scope.some((s) => s.state === 'CONTINGENCY');
      return {
        generatedAt: snapshot.generatedAt,
        problem:
          hasProblem(scope, opts.acceptContingency) || lacksReading(scope, opts.uf, opts.doc),
        okText: contingency ? 'no ar, com contingência' : 'tudo normal',
        changes,
        board: () =>
          formatStatus(snapshot, opts.uf, { color: io.color, doc: opts.doc, now: now() }),
        changesJson,
        boardJson: () => ({ services: read, unread: unreadIn(read, opts.uf, opts.doc) }),
      };
    },
  };
}

function nfseSource(opts: WatchOptions, io: RunIO, now: () => number): Source {
  let previous: NfseSnapshot | null = null;
  return {
    where: 'NFS-e Nacional',
    plural: false,
    owner: 'da NFS-e',
    async read() {
      const snapshot = await fetchNfse(opts.url, io.fetch);
      const changes = previous ? describeNfseChanges(previous, snapshot) : [];
      const changesJson = previous ? nfseChanges(previous, snapshot) : [];
      previous = snapshot;
      return {
        generatedAt: snapshot.measuredAt,
        problem: !isNfseUp(snapshot),
        okText: 'tudo no ar',
        changes,
        board: () => formatNfse(snapshot, { color: io.color, now: now() }),
        changesJson,
        boardJson: () => ({ services: snapshot.services, unread: unreadNfse(snapshot) }),
      };
    },
  };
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
 * Com `json`, o stdout leva só um objeto JSON por linha, e o resto vai para o stderr.
 */
export async function watch(opts: WatchOptions, io: RunIO): Promise<number> {
  const sleep = io.sleep ?? defaultSleep;
  const now = io.now ?? Date.now;
  const deadline = opts.maxWaitMin === undefined ? null : now() + opts.maxWaitMin * 60_000;
  const source = opts.nfse ? nfseSource(opts, io, now) : sefazSource(opts, io, now);
  const { where } = source;
  const printJson = (line: object) => io.stdout(JSON.stringify(line));
  io.stderr(
    opts.untilOk
      ? `Esperando ${where} ${source.plural ? 'voltarem' : 'voltar'} ao normal, lendo a cada ${opts.intervalS} s.`
      : `Vigiando ${where}, lendo a cada ${opts.intervalS} s. Sai com 2 se algo sair do normal.`
  );

  let last: string | null = null;
  let warnedStale = false;
  let failures = 0;
  for (;;) {
    try {
      const reading = await source.read();
      const { generatedAt, problem, okText } = reading;
      failures = 0;
      const note = staleNote(generatedAt, now());
      if (last === null) {
        if (opts.json) printJson({ type: 'reading', generatedAt, ...reading.boardJson() });
        else io.stdout(reading.board());
      } else if (generatedAt !== last) {
        const stamp = updatedAt(generatedAt);
        if (opts.json) {
          for (const c of reading.changesJson) printJson({ type: 'change', generatedAt, ...c });
        } else {
          for (const line of reading.changes) io.stdout(stamp ? `${line} · ${stamp}` : line);
        }
      }
      // O quadro em texto já traz o aviso de leitura velha; o JSON, não.
      if (note && !warnedStale && (opts.json || last !== null)) io.stderr(note);
      warnedStale = note !== null;
      last = generatedAt;
      if (!opts.untilOk && problem) return EXIT_PROBLEM;
      if (!opts.untilOk && note !== null) {
        const why = Number.isNaN(Date.parse(generatedAt)) ? 'leitura sem data' : 'leitura velha';
        io.stderr(
          `Saindo com código 2: a coleta parou (${why}), não é uma queda confirmada ${source.owner}.`
        );
        return EXIT_PROBLEM;
      }
      if (opts.untilOk && !problem && note === null) {
        (opts.json ? io.stderr : io.stdout)(`${where}: ${okText}.`);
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
      if (last === null) return EXIT_ERROR;
      return opts.untilOk || isStale(last, now()) ? EXIT_PROBLEM : EXIT_OK;
    }
    await sleep(Math.min(opts.intervalS * 1000, left));
  }
}
