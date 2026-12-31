import {
  AGENDA_MAX_DAYS,
  agendaView,
  fetchMaintenance,
  fetchNews,
  formatAgenda,
} from './agenda.js';
import { formatStatus, staleNote } from './format.js';
import {
  INCIDENT_DEFAULT_DAYS,
  INCIDENT_MAX_DAYS,
  fetchIncidents,
  formatIncidents,
  incidentsView,
} from './incidents.js';
import { fetchNfse, formatNfse, isNfse, isNfseOk, unreadNfse } from './nfse.js';
import {
  DEFAULT_SITE_URL,
  DOC_LABELS,
  docKey,
  fetchStatus,
  filterList,
  isSiteUrl,
  isStale,
  lacksReading,
  servicesOf,
  unreadIn,
} from './status.js';
import type { Filter, ServiceStatus, StatusSnapshot } from './status.js';
import { parseUf } from './uf.js';
import {
  UPTIME_MAX_DAYS,
  fetchUptimeDaily,
  formatUptime,
  uptimeDay,
  uptimeView,
} from './uptime.js';
import { watch } from './watch.js';

/** Saída de `0`: leitura válida sem problema no escopo; `1`: erro de uso ou de leitura;
 * `2`: problema, trecho aberto ou leitura velha/incompleta. */
export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_PROBLEM = 2;

/** Intervalo padrão e mínimo do `watch`, em segundos. O site muda a cada 5 minutos. */
export const WATCH_DEFAULT_INTERVAL_S = 60;
export const WATCH_MIN_INTERVAL_S = 30;
/** Um dia. Acima de uns 24 dias, o `setTimeout` estoura e passa a não esperar nada. */
export const WATCH_MAX_INTERVAL_S = 86_400;

export interface RunIO {
  fetch: typeof fetch;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Cores ANSI ligadas (terminal interativo, sem NO_COLOR). */
  color: boolean;
  version: string;
  /** Espera do `watch` entre leituras. Padrão: `setTimeout`. */
  sleep?: (ms: number) => Promise<void>;
  /** Relógio, para a idade da leitura e o `--max-wait`. Padrão: `Date.now`. */
  now?: () => number;
}

export const HELP = `Monitor SEFAZ no terminal

Uso:
  monitor-sefaz status [UF...] [--doc <documentos>] [--accept-contingency] [--json]
                       [--url <site>]
  monitor-sefaz watch [UF...] [--doc <documentos>] [--interval <s>] [--until-ok]
                      [--max-wait <min>] [--accept-contingency] [--json] [--url <site>]
  monitor-sefaz incidents [UF...] [--doc <documentos>] [--days <dias>] [--json] [--url <site>]
  monitor-sefaz agenda [--doc <documentos>] [--days <dias>] [--json] [--url <site>]
  monitor-sefaz uptime [UF...] [--doc <documentos>] [--month <AAAA-MM> | --days <dias>]
                       [--json] [--url <site>]

Exemplos:
  npx @monitor-sefaz/cli status MT             estado dos documentos de MT
  npx @monitor-sefaz/cli status "Mato Grosso"  também aceita o nome do estado
  npx @monitor-sefaz/cli status SP MG --doc nfe,cte
                                               a NF-e e o CT-e de SP e de MG
  npx @monitor-sefaz/cli status                UFs com algum serviço fora do normal
  npx @monitor-sefaz/cli status --doc nfse     estado da NFS-e Nacional (Sefin e ADN)
  npx @monitor-sefaz/cli watch MT --doc nfe    vigia a NF-e de MT e sai com 2 se cair
  npx @monitor-sefaz/cli watch --doc nfse      vigia a NFS-e Nacional
  npx @monitor-sefaz/cli watch SP --until-ok   espera a SEFAZ-SP voltar e sai com 0
  npx @monitor-sefaz/cli incidents MT --doc nfe,cte --days 3
                                               quedas e instabilidades dos últimos 3 dias
  npx @monitor-sefaz/cli agenda --doc nfe      paradas do SVRS e datas das Notas Técnicas
  npx @monitor-sefaz/cli uptime SP --doc nfe --month 2026-12
                                               quanto a NF-e de SP ficou no ar em dezembro

Opções:
  --doc <documentos> só estes (nfe, nfce, cte, mdfe...), separados por vírgula: nfe,cte.
                     Ou nfse, sozinha e sem a UF, no status e watch
  --accept-contingency
                     a contingência (SVC) conta como no ar no código de saída e no watch
  --json             imprime em JSON; no watch, uma linha por leitura ou mudança (NDJSON)
  --url <site>       lê de outra instância do Monitor SEFAZ
  -h, --help         esta ajuda
  -v, --version      versão do CLI

Opções do watch:
  --interval <s>     segundos entre leituras (padrão ${WATCH_DEFAULT_INTERVAL_S}, de ${WATCH_MIN_INTERVAL_S} a ${WATCH_MAX_INTERVAL_S})
  --until-ok         em vez de esperar cair, espera tudo voltar ao normal
  --max-wait <min>   desiste depois desse tempo (0 vigiando, 2 com --until-ok)

Opções de incidents:
  --days <dias>      período, em dias (padrão ${INCIDENT_DEFAULT_DAYS}, de 1 a ${INCIDENT_MAX_DAYS})

Opções da agenda:
  --days <dias>      só os próximos dias (de 1 a ${AGENDA_MAX_DAYS}; sem ele, tudo o que há marcado)

Opções de uptime (sem elas, o mês em andamento):
  --month <AAAA-MM>  um mês, como 2026-12; o mês em andamento vai até hoje
  --days <dias>      os últimos dias, contando hoje (de 1 a ${UPTIME_MAX_DAYS})

Código de saída, um só para tudo o que foi pedido: no status e watch, 0 tudo
operacional; 2 algum serviço fora do normal, sem leitura ou com leitura velha.
Em incidents, 0 leitura válida sem trecho aberto no arquivo; 2 trecho ainda
aberto, leitura velha ou período sem cobertura completa. Na agenda, 0 leitura feita;
2 leitura de mais de 3 horas. Em uptime, 0 período medido por inteiro, com leitura de
tudo o que foi pedido; 2 período medido em parte ou sem medida, serviço sem leitura ou
coleta parada. Em todos, 1 erro.`;

export interface Args {
  command?: string;
  /** As UFs pedidas, como foram digitadas. Vazia = todas. */
  ufs: string[];
  /** Os documentos do `--doc`, como foram digitados. Vazia = todos. */
  docs: string[];
  json: boolean;
  url: string;
  help: boolean;
  version: boolean;
  intervalS: number;
  untilOk: boolean;
  acceptContingency: boolean;
  /** Em minutos; ausente = sem limite. */
  maxWaitMin?: number;
  /** Em dias; ausente = o padrão de cada comando. */
  days?: number;
  /** `AAAA-MM`, no `uptime`; ausente = o mês em andamento ou `--days`. */
  month?: string;
}

/** Opções que levam um valor, nas formas `--op valor` e `--op=valor`. */
const VALUE_OPTIONS = ['--url', '--doc', '--interval', '--max-wait', '--days', '--month'] as const;
type ValueOption = (typeof VALUE_OPTIONS)[number];

/** "nfe,cte" → ["nfe", "cte"]. */
const splitList = (value: string): string[] => value.split(',').map((item) => item.trim());

const MISSING: Record<ValueOption, string> = {
  '--url': 'faltou o endereço depois de --url',
  '--doc': 'faltou o documento depois de --doc',
  '--interval': 'faltou o número de segundos depois de --interval',
  '--max-wait': 'faltou o número de minutos depois de --max-wait',
  '--days': 'faltou o número de dias depois de --days',
  '--month': 'faltou o mês depois de --month, como 2026-12',
};

function isValueOption(name: string): name is ValueOption {
  return (VALUE_OPTIONS as readonly string[]).includes(name);
}

function positiveNumber(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseArgs(argv: readonly string[]): Args | string {
  const args: Args = {
    ufs: [],
    docs: [],
    json: false,
    url: DEFAULT_SITE_URL,
    help: false,
    version: false,
    intervalS: WATCH_DEFAULT_INTERVAL_S,
    untilOk: false,
    acceptContingency: false,
  };
  const positional: string[] = [];
  const seen = new Set<ValueOption>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (isValueOption(name)) {
      const value = eq > 0 ? a.slice(eq + 1) : argv[++i];
      if (!value) return MISSING[name];
      // Ficar com o último deixaria de olhar o que a pessoa pediu primeiro, sem dizer nada.
      if (seen.has(name)) {
        const each =
          name === '--doc' ? ' Para vários documentos, separe por vírgula: --doc nfe,cte.' : '';
        return `${name} apareceu mais de uma vez: use um valor só.${each}`;
      }
      seen.add(name);
      if (name === '--url') args.url = value;
      else if (name === '--doc') {
        args.docs = splitList(value);
        // Em "--doc nfe, cte", o cte viraria uma UF. Melhor dizer o que houve.
        if (args.docs.includes(''))
          return `--doc tem uma vírgula sobrando: "${value}". Escreva a lista sem espaços: --doc nfe,cte.`;
      } else if (name === '--days') {
        const n = Number(value);
        args.days = /^\d+$/.test(value) ? n : NaN;
      } else if (name === '--month') {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) {
          return `--month inválido: ${value}. Use o formato AAAA-MM, como 2026-12.`;
        }
        args.month = value;
      } else {
        const n = positiveNumber(value);
        if (n === null) return `${name} precisa de um número maior que zero`;
        if (name === '--interval') args.intervalS = n;
        else args.maxWaitMin = n;
      }
    } else if (a === '--json') args.json = true;
    else if (a === '--until-ok') args.untilOk = true;
    else if (a === '--accept-contingency') args.acceptContingency = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else if (a === '-v' || a === '--version') args.version = true;
    else if (a.startsWith('-')) return `opção desconhecida: ${a}`;
    else positional.push(a);
  }
  const [command, ...ufs] = positional;
  const maxDays =
    command === 'agenda'
      ? AGENDA_MAX_DAYS
      : command === 'uptime'
        ? UPTIME_MAX_DAYS
        : INCIDENT_MAX_DAYS;
  if (args.days !== undefined && !(args.days >= 1 && args.days <= maxDays)) {
    return `--days precisa de um número inteiro de 1 a ${maxDays}`;
  }
  args.command = command;
  args.ufs = ufs.flatMap((typed) => {
    const items = splitList(typed).filter((uf) => uf !== '');
    // Uma UF vazia (uma variável sem valor no script) é erro, e não um pedido de todas.
    return items.length ? items : [typed];
  });
  return args;
}

/** Os serviços que o pedido cobre: as UFs (ou todas) e, com `--doc`, só aqueles documentos. */
export function scopeOf(snapshot: StatusSnapshot, uf?: Filter, doc?: Filter): ServiceStatus[] {
  const ufs = filterList(uf);
  const docs = filterList(doc);
  const services = ufs.length ? ufs.flatMap((u) => servicesOf(snapshot, u)) : snapshot.services;
  return docs.length ? services.filter((s) => docs.includes(s.document)) : services;
}

/**
 * Algum serviço do escopo fora do normal (queda, contingência, instabilidade ou sem dados)?
 * Com `acceptContingency`, a contingência não conta: quem já emite pelo SVC está no ar.
 */
export function hasProblem(scope: readonly ServiceStatus[], acceptContingency = false): boolean {
  return scope.some(
    (s) => s.state !== 'OPERATIONAL' && !(acceptContingency && s.state === 'CONTINGENCY')
  );
}

function readError(err: unknown): string {
  return `Não foi possível ler o status: ${err instanceof Error ? err.message : String(err)}`;
}

/** `status --doc nfse`: a NFS-e é nacional, sem UF, e vem de outro arquivo do site. */
async function runNfse(args: Args, io: RunIO): Promise<number> {
  let snapshot;
  try {
    snapshot = await fetchNfse(args.url, io.fetch);
  } catch (err) {
    io.stderr(readError(err));
    return EXIT_ERROR;
  }
  const now = (io.now ?? Date.now)();
  if (args.json) {
    io.stdout(JSON.stringify({ ...snapshot, unread: unreadNfse(snapshot) }, null, 2));
    const note = staleNote(snapshot.measuredAt, now);
    if (note) io.stderr(note);
  } else {
    io.stdout(formatNfse(snapshot, { color: io.color, now }));
  }
  return isNfseOk(snapshot, now) ? EXIT_OK : EXIT_PROBLEM;
}

async function runIncidents(args: Args, uf: string[], doc: string[], io: RunIO): Promise<number> {
  let archive;
  try {
    archive = await fetchIncidents(args.url, io.fetch);
  } catch (err) {
    io.stderr(
      `Não foi possível ler as ocorrências: ${err instanceof Error ? err.message : String(err)}`
    );
    return EXIT_ERROR;
  }
  const view = incidentsView(
    archive,
    uf,
    doc,
    args.days ?? INCIDENT_DEFAULT_DAYS,
    (io.now ?? Date.now)()
  );
  if (args.json) {
    io.stdout(JSON.stringify(view, null, 2));
    for (const warning of view.warnings) io.stderr(warning);
  } else {
    io.stdout(formatIncidents(view, io.color));
  }
  return view.incomplete || view.incidents.some((incident) => incident.open)
    ? EXIT_PROBLEM
    : EXIT_OK;
}

async function runUptime(args: Args, uf: string[], doc: string[], io: RunIO): Promise<number> {
  let daily;
  try {
    daily = await fetchUptimeDaily(args.url, io.fetch);
  } catch (err) {
    io.stderr(
      `Não foi possível ler a disponibilidade: ${err instanceof Error ? err.message : String(err)}`
    );
    return EXIT_ERROR;
  }
  const now = (io.now ?? Date.now)();
  const ask =
    args.days !== undefined
      ? { days: args.days }
      : { month: args.month ?? uptimeDay(now).slice(0, 7) };
  const view = uptimeView(daily, uf, doc, ask, now);
  if (args.json) {
    io.stdout(JSON.stringify(view, null, 2));
    for (const warning of view.warnings) io.stderr(warning);
  } else {
    io.stdout(formatUptime(view));
  }
  return view.incomplete ? EXIT_PROBLEM : EXIT_OK;
}

async function runAgenda(args: Args, doc: string[], io: RunIO): Promise<number> {
  let files;
  try {
    // As duas leituras contam: sem uma delas, "nada marcado" esconderia uma parada ou uma data.
    files = await Promise.all([
      fetchMaintenance(args.url, io.fetch),
      fetchNews(args.url, io.fetch),
    ]);
  } catch (err) {
    io.stderr(`Não foi possível ler a agenda: ${err instanceof Error ? err.message : String(err)}`);
    return EXIT_ERROR;
  }
  const now = (io.now ?? Date.now)();
  const view = agendaView(...files, doc, args.days ?? null, now);
  if (args.json) {
    io.stdout(JSON.stringify(view, null, 2));
    for (const warning of view.warnings) io.stderr(warning);
  } else {
    io.stdout(formatAgenda(view, now));
  }
  return view.stale ? EXIT_PROBLEM : EXIT_OK;
}

export async function run(argv: readonly string[], io: RunIO): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === 'string') {
    io.stderr(`${args}\n\n${HELP}`);
    return EXIT_ERROR;
  }
  if (args.version) {
    io.stdout(io.version);
    return EXIT_OK;
  }
  if (args.help || !args.command) {
    io.stdout(HELP);
    return EXIT_OK;
  }
  if (!['status', 'watch', 'incidents', 'agenda', 'uptime'].includes(args.command)) {
    io.stderr(`comando desconhecido: ${args.command}\n\n${HELP}`);
    return EXIT_ERROR;
  }
  if (args.command !== 'watch') {
    const watchOption = ['--interval', '--until-ok', '--max-wait'].find((option) =>
      argv.some((arg) => arg === option || arg.startsWith(`${option}=`))
    );
    if (watchOption) {
      io.stderr(`${watchOption} vale só no watch.`);
      return EXIT_ERROR;
    }
  }
  const hasDays = ['incidents', 'agenda', 'uptime'].includes(args.command);
  if (!hasDays && args.days !== undefined) {
    io.stderr('--days vale só em incidents, agenda e uptime.');
    return EXIT_ERROR;
  }
  if (args.month !== undefined && args.command !== 'uptime') {
    io.stderr('--month vale só em uptime.');
    return EXIT_ERROR;
  }
  if (args.month !== undefined && args.days !== undefined) {
    io.stderr('Use --month ou --days, não os dois.');
    return EXIT_ERROR;
  }
  if (hasDays && args.acceptContingency) {
    io.stderr('--accept-contingency vale só no status e watch.');
    return EXIT_ERROR;
  }
  if (args.command === 'agenda' && args.ufs.length > 0) {
    io.stderr(
      'A agenda é a mesma para todos os estados: não há filtro de UF. Para escolher o documento, use --doc nfe.'
    );
    return EXIT_ERROR;
  }
  const uf: string[] = [];
  for (const typed of args.ufs) {
    const parsed = parseUf(typed);
    if (!parsed) {
      const hint = docKey(typed)
        ? ' Vários documentos vão juntos, separados por vírgula: --doc nfe,cte.'
        : args.ufs.length > 1
          ? ' Nome com espaço vai entre aspas: "Mato Grosso".'
          : '';
      io.stderr(
        `UF inválida: ${typed.trim() || '(vazia)'}. Use a sigla ou o nome do estado, por exemplo MT.${hint}`
      );
      return EXIT_ERROR;
    }
    if (!uf.includes(parsed)) uf.push(parsed);
  }
  const nfse = args.docs.some(isNfse);
  if (nfse && args.command === 'incidents') {
    io.stderr(
      'O arquivo de ocorrências da SEFAZ não inclui a NFS-e Nacional. Use status --doc nfse para o estado atual.'
    );
    return EXIT_ERROR;
  }
  if (nfse && args.command === 'uptime') {
    io.stderr(
      'A disponibilidade da NFS-e Nacional não está no uptime: ela sai no relatório do mês, no site. ' +
        'Use status --doc nfse para o estado atual.'
    );
    return EXIT_ERROR;
  }
  if (nfse && args.command === 'agenda') {
    io.stderr('A agenda não inclui a NFS-e Nacional: ela é das Notas Técnicas e do SVRS.');
    return EXIT_ERROR;
  }
  if (nfse && args.docs.some((doc) => !isNfse(doc))) {
    io.stderr(
      'A NFS-e não se mistura com os outros documentos. Peça à parte: ' +
        `${args.command} --doc nfse.`
    );
    return EXIT_ERROR;
  }
  if (nfse && uf.length > 0) {
    io.stderr(
      'A NFS-e Nacional é uma só para o país todo. Use sem a UF: ' + `${args.command} --doc nfse.`
    );
    return EXIT_ERROR;
  }
  const doc: string[] = [];
  for (const typed of nfse ? [] : args.docs) {
    const key = docKey(typed);
    if (!key) {
      io.stderr(
        `Documento inválido: ${typed}. Use um destes: ${DOC_LABELS.join(', ')}${hasDays ? '' : ', NFS-e'}.`
      );
      return EXIT_ERROR;
    }
    if (!doc.includes(key)) doc.push(key);
  }
  if (!isSiteUrl(args.url)) {
    io.stderr(
      `Endereço inválido em --url: ${args.url}. Use o endereço completo, com http:// ou https://.`
    );
    return EXIT_ERROR;
  }

  if (args.command === 'watch') {
    if (args.intervalS < WATCH_MIN_INTERVAL_S) {
      io.stderr(`--interval mínimo é ${WATCH_MIN_INTERVAL_S} s: o site só muda a cada 5 minutos.`);
      return EXIT_ERROR;
    }
    if (args.intervalS > WATCH_MAX_INTERVAL_S) {
      io.stderr(`--interval máximo é ${WATCH_MAX_INTERVAL_S} s (um dia).`);
      return EXIT_ERROR;
    }
    return watch(
      {
        url: args.url,
        uf,
        doc,
        nfse,
        intervalS: args.intervalS,
        untilOk: args.untilOk,
        acceptContingency: args.acceptContingency,
        maxWaitMin: args.maxWaitMin,
        json: args.json,
      },
      io
    );
  }

  if (args.command === 'agenda') return runAgenda(args, doc, io);
  if (args.command === 'incidents') return runIncidents(args, uf, doc, io);
  if (args.command === 'uptime') return runUptime(args, uf, doc, io);
  if (nfse) return runNfse(args, io);

  let snapshot;
  try {
    snapshot = await fetchStatus(args.url, io.fetch);
  } catch (err) {
    io.stderr(readError(err));
    return EXIT_ERROR;
  }

  const now = (io.now ?? Date.now)();
  const scope = scopeOf(snapshot, uf, doc);
  if (args.json) {
    const { generatedAt } = snapshot;
    const unread = unreadIn(scope, uf, doc);
    io.stdout(JSON.stringify({ generatedAt, services: scope, unread }, null, 2));
    const note = staleNote(generatedAt, now);
    if (note) io.stderr(note);
  } else {
    io.stdout(formatStatus(snapshot, uf, { color: io.color, doc, now }));
  }
  const ok =
    !hasProblem(scope, args.acceptContingency) &&
    !lacksReading(scope, uf, doc) &&
    !isStale(snapshot.generatedAt, now);
  return ok ? EXIT_OK : EXIT_PROBLEM;
}
