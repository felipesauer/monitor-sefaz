import type {
  DataSource,
  IncidentRun,
  Maintenance,
  NewsItem,
  NfseService,
  NfseMunicipalityStatus,
  PlannedOutage,
  ServiceStatus,
  State,
  UptimeCount,
} from './data.js';
import {
  DOCS,
  STATE_LABEL,
  UFS,
  UF_NAMES,
  brasilia,
  docLabel,
  docRank,
  duration,
  fold,
  isNfse,
  isUp,
  parseDoc,
  parseUf,
  portalText,
  type Doc,
  type Uf,
} from './labels.js';
import {
  IMPACT_LABEL,
  changeData,
  dayOf,
  describeChange,
  latestChanges,
  latestObligations,
  noteFor,
  rolloutDate,
  within,
  type Change,
  type Impact,
} from './changes.js';
import {
  SVRS_MAINTENANCE,
  inSvrsMaintenance,
  nextSvrsMaintenance,
  outageSpan,
  upcomingOutages,
  windowStatus,
} from './maintenance.js';
import {
  citedIn,
  dateOf,
  hasWords,
  kindOf,
  notesIn,
  notesWithoutDates,
  statedDates,
  timeline,
} from './timeline.js';
import {
  firstOfLastDays,
  fromReport,
  percent,
  percentText,
  sumDaily,
  type UptimeTotals,
} from './uptime.js';

/** Leitura mais velha que isso ganha um aviso: a coleta roda a cada 5 minutos. */
export const STALE_AFTER_MS = 20 * 60_000;

/** O mesmo para as publicações, que a coleta busca de hora em hora. */
export const NEWS_STALE_AFTER_MS = 3 * 3_600_000;

/** Nome do calendário da manutenção do SVRS dentro de `data/` do site. */
export const SVRS_CALENDAR_FILE = 'manutencao-svrs.ics';

export interface ToolContext {
  data: DataSource;
  now: () => number;
}

export interface ToolResult {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
}

export interface Tool extends ToolDefinition {
  run(args: Record<string, unknown>, ctx: ToolContext): Promise<ToolResult>;
}

/** Erro de argumento: vira um resultado com `isError`, para o assistente corrigir. */
export class ToolInputError extends Error {}

/** Nomes que um assistente costuma mandar em português, e o parâmetro certo. */
const ALIASES: Record<string, string> = {
  documento: 'document',
  estado: 'uf',
  dias: 'days',
  mes: 'month',
  limite: 'limit',
  categoria: 'category',
  busca: 'query',
  impacto: 'impact',
  nota: 'note',
  municipio: 'name',
  nome: 'name',
};

/**
 * Recusa o parâmetro que a ferramenta não tem. Ignorar calado fazia um
 * `documento: "BPe"` voltar com todos os documentos, como se fosse a resposta.
 */
export function rejectUnknownArgs(tool: Tool, args: Record<string, unknown>): void {
  const known = Object.keys((tool.inputSchema.properties ?? {}) as Record<string, unknown>);
  const unknown = Object.keys(args).filter((key) => !known.includes(key));
  if (unknown.length === 0) return;
  const hints = unknown
    .map((key) => ALIASES[fold(key)])
    .filter((name): name is string => name !== undefined && known.includes(name));
  throw new ToolInputError(
    `Parâmetro desconhecido: ${unknown.map((k) => `"${k.slice(0, 40)}"`).join(', ')}. ` +
      (known.length > 0
        ? `Esta ferramenta aceita: ${known.join(', ')}.`
        : 'Esta ferramenta não tem parâmetros.') +
      (hints.length > 0 ? ` Use ${hints.map((h) => `"${h}"`).join(', ')}.` : '')
  );
}

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const UF_PROPERTY = {
  type: 'string',
  description:
    'Sigla da UF, por exemplo "MT" ou "SP". Também aceita "SEFAZ-MT" e o nome do estado.',
};

const DOC_PROPERTY = {
  type: 'string',
  enum: DOCS,
  description: 'Documento fiscal: NFe, NFCe, CTe, MDFe, DCe, BPe, NFCom ou NF3e.',
};

function text(body: string, structuredContent?: Record<string, unknown>): ToolResult {
  return { content: [{ type: 'text', text: body }], structuredContent };
}

function optionalUf(args: Record<string, unknown>): Uf | null {
  const raw = args.uf;
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new ToolInputError('"uf" precisa ser um texto, como "MT".');
  const uf = parseUf(raw);
  if (!uf) throw new ToolInputError(`UF desconhecida: "${raw}". Use a sigla, como "MT" ou "SP".`);
  return uf;
}

function optionalDoc(args: Record<string, unknown>): Doc | null {
  const raw = args.document;
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new ToolInputError('"document" precisa ser um texto.');
  const doc = parseDoc(raw);
  if (!doc && isNfse(raw)) {
    throw new ToolInputError(
      'A NFS-e não passa pela SEFAZ e não está nesta ferramenta. Use get_nfse_status para saber ' +
        'se a NFS-e Nacional está no ar.'
    );
  }
  if (!doc)
    throw new ToolInputError(`Documento desconhecido: "${raw}". Use um de: ${DOCS.join(', ')}.`);
  return doc;
}

function optionalInt(
  args: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = args[key];
  if (raw === undefined || raw === null) return fallback;
  const value = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new ToolInputError(`"${key}" precisa ser um número inteiro de ${min} a ${max}.`);
  }
  return value;
}

function optionalBool(args: Record<string, unknown>, key: string): boolean | null {
  const raw = args[key];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'boolean') throw new ToolInputError(`"${key}" precisa ser true ou false.`);
  return raw;
}

function optionalChoice<T extends string>(
  args: Record<string, unknown>,
  key: string,
  choices: Record<T, string>
): T | null {
  const raw = args[key];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string' || !Object.hasOwn(choices, raw)) {
    throw new ToolInputError(`"${key}" precisa ser um de: ${Object.keys(choices).join(', ')}.`);
  }
  return raw as T;
}

/** Quantos caracteres uma busca pode ter. */
const MAX_QUERY = 100;

function optionalText(args: Record<string, unknown>, key: string): string | null {
  const raw = args[key];
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || raw.length > MAX_QUERY) {
    throw new ToolInputError(`"${key}" precisa ser um texto de até ${MAX_QUERY} caracteres.`);
  }
  return raw;
}

/**
 * O que falta na leitura dentro do filtro: "BP-e em MG, SP". Todo documento existe
 * nas 27 UFs, então o que não veio no status é falta de dado, e não serviço parado.
 */
function unreadIn(
  services: readonly ServiceStatus[],
  uf: Uf | null,
  doc: Doc | null
): { document: Doc; ufs: Uf[] }[] {
  const read = new Set(services.map((s) => `${s.document}:${s.uf}`));
  return (doc ? [doc] : DOCS)
    .map((d) => ({
      document: d,
      ufs: (uf ? [uf] : UFS).filter((u) => !read.has(`${d}:${u}`)),
    }))
    .filter((gap) => gap.ufs.length > 0);
}

/** "BP-e em MG, SP; NF3e em MT", ou "NF-e, BP-e em RJ" quando a UF é uma só. */
function unreadText(gaps: readonly { document: Doc; ufs: Uf[] }[], uf: Uf | null): string {
  if (uf) return `${gaps.map((g) => docLabel(g.document)).join(', ')} em ${uf}`;
  return gaps.map((g) => `${docLabel(g.document)} em ${g.ufs.join(', ')}`).join('; ');
}

/** Página do estado no site: `sefaz-mt/`. */
export function ufPage(siteUrl: string, uf: Uf): string {
  return `${siteUrl}sefaz-${uf.toLowerCase()}/`;
}

/** Endereço do calendário da manutenção do SVRS. */
export function calendarUrl(siteUrl: string): string {
  return `${siteUrl}data/${SVRS_CALENDAR_FILE}`;
}

function splitId(id: string): { document: string; uf: string } {
  const [document = id, uf = ''] = id.split(':');
  return { document, uf };
}

function serviceLine(s: ServiceStatus): string {
  const extra: string[] = [`autorizador ${s.authorizer}`];
  if (s.state !== 'OPERATIONAL') {
    if (s.cStat !== null) extra.push(`cStat ${s.cStat}${s.xMotivo ? `: ${s.xMotivo}` : ''}`);
    else if (s.xMotivo) extra.push(s.xMotivo);
  }
  return `- ${docLabel(s.document)}: ${STATE_LABEL[s.state]} (${extra.join(', ')})`;
}

const NO_DATE_NOTE =
  'Atenção: a última leitura veio sem data: não dá para saber se os dados são recentes.';

/** O aviso de leitura velha do status, das ocorrências e da disponibilidade. */
function freshnessNote(generatedAt: string, now: number): string | null {
  const at = Date.parse(generatedAt);
  if (Number.isNaN(at)) return NO_DATE_NOTE;
  const age = now - at;
  if (age <= STALE_AFTER_MS) return null;
  return (
    `Atenção: a última leitura é de ${duration(age)} atrás; a coleta pode estar atrasada, ` +
    'e não dá para dizer o que aconteceu depois dela.'
  );
}

/** O aviso de leitura velha das publicações. */
function newsFreshnessNote(updatedAt: string, now: number): string | null {
  const at = Date.parse(updatedAt);
  if (Number.isNaN(at)) return NO_DATE_NOTE;
  const age = now - at;
  if (age <= NEWS_STALE_AFTER_MS) return null;
  return (
    `Atenção: as publicações foram lidas há ${duration(age)}; a coleta pode estar atrasada, ` +
    'e o que saiu depois disso não está aqui.'
  );
}

/** "16/12/2026, 13:00", ou "data desconhecida" quando não dá para ler a data. */
function readingDate(iso: string): string {
  const at = Date.parse(iso);
  return Number.isNaN(at) ? 'data desconhecida' : brasilia(at);
}

/** "domingo, 27/12/2026, das 07:00 às 09:00": quando é a parada, com o que o aviso diz. */
function outageWhen(outage: PlannedOutage): string {
  const { start, end } = outageSpan(outage);
  const day = weekdayFmt.format(start);
  if (outage.start === null) return `${day}, sem horário claro no aviso`;
  const from = brasilia(start).slice(-5);
  if (outage.end === null) return `${day}, a partir das ${from}`;
  const sameDay = weekdayFmt.format(end) === day;
  return `${day}, das ${from} às ${sameDay ? brasilia(end).slice(-5) : brasilia(end)}`;
}

/** As paradas anunciadas; `null` se não deu para ler, e aí vale a janela de sempre. */
async function readMaintenance(data: DataSource): Promise<Maintenance | null> {
  try {
    return await data.maintenance();
  } catch {
    return null;
  }
}

function maintenanceNote(
  services: readonly ServiceStatus[],
  file: Maintenance | null,
  now: number
): string | null {
  const failing = services.filter((s) => s.authorizer === 'SVRS' && s.state !== 'OPERATIONAL');
  if (failing.length === 0) return null;
  const announced = upcomingOutages(file, now).find(
    (o) =>
      o.start !== null &&
      outageSpan(o).start <= now &&
      failing.some((s) => o.documents.includes(s.document))
  );
  if (announced) {
    return `O portal do SVRS anunciou uma parada para agora (${outageWhen(announced)}): ${announced.title}.`;
  }
  if (!inSvrsMaintenance(now) || windowStatus(file, now).status === 'clear') return null;
  return (
    'Agora é a janela de manutenção programada do SVRS (domingo, das 7h às 9h em Brasília): ' +
    'queda dos serviços atendidos pelo SVRS nesse horário é esperada.'
  );
}

function serviceData(s: ServiceStatus): Record<string, unknown> {
  return {
    id: s.id,
    document: s.document,
    uf: s.uf,
    authorizer: s.authorizer,
    state: s.state,
    stateLabel: STATE_LABEL[s.state],
    // Sem dados não é fora do ar: o monitor não conseguiu ler a fonte.
    up: s.state === 'ERROR' ? null : isUp(s.state),
    cStat: s.cStat,
    xMotivo: s.xMotivo,
  };
}

const getStatus: Tool = {
  name: 'get_sefaz_status',
  title: 'Status da SEFAZ',
  description:
    'Diz se a SEFAZ está no ar agora: o estado de cada documento fiscal (NF-e, NFC-e, CT-e, MDF-e, ' +
    'DC-e, BP-e, NFCom, NF3e) numa UF, ou, sem UF, quais serviços do Brasil estão fora do normal. ' +
    'Dados do Monitor SEFAZ, lidos a cada 5 minutos. Estados: Operacional; Contingência (a SEFAZ ' +
    'autoriza pelo SVC, a nota sai); Instável (lenta ou com falhas); Indisponível (fora do ar); ' +
    'Sem dados (o monitor não conseguiu ler a fonte).',
  inputSchema: {
    type: 'object',
    properties: { uf: UF_PROPERTY, document: DOC_PROPERTY },
    additionalProperties: false,
  },
  annotations: { title: 'Status da SEFAZ', ...READ_ONLY },
  async run(args, ctx) {
    const uf = optionalUf(args);
    const doc = optionalDoc(args);
    const snapshot = await ctx.data.status();
    const now = ctx.now();
    const services = snapshot.services
      .filter((s) => (!uf || s.uf === uf) && (!doc || s.document === doc))
      .sort((a, b) => a.uf.localeCompare(b.uf) || docRank(a.document) - docRank(b.document));
    const at = Date.parse(snapshot.generatedAt);
    const stamp = Number.isNaN(at) ? snapshot.generatedAt : `${brasilia(at)} (Brasília)`;
    const known = services.filter((s) => s.state !== 'ERROR');
    const noData = services.filter((s) => s.state === 'ERROR');
    const up = known.filter((s) => isUp(s.state)).length;
    const lines: string[] = [];
    let page = ctx.data.siteUrl;
    const gaps = unreadIn(snapshot.services, uf, doc);

    if (uf) {
      page = ufPage(ctx.data.siteUrl, uf);
      const scope = doc ? `${docLabel(doc)} na SEFAZ-${uf}` : `SEFAZ-${uf}`;
      lines.push(`${scope} (${UF_NAMES[uf]}), leitura de ${stamp}:`);
      if (services.length === 0) {
        lines.push(
          doc
            ? `Sem leitura de ${docLabel(doc)} em ${uf} agora: não dá para dizer se está no ar.`
            : `O monitor não tem leitura de ${uf} agora.`
        );
      } else {
        lines.push(...services.map(serviceLine));
        if (known.length > 0) lines.push(`${up} de ${known.length} no ar.`);
        if (noData.length > 0) {
          const docs = noData.map((s) => docLabel(s.document)).join(', ');
          lines.push(
            `Sem dados de ${docs}: não dá para dizer se ${noData.length === 1 ? 'está' : 'estão'} no ar.`
          );
        }
        if (gaps.length > 0) {
          lines.push(`Sem leitura agora: ${gaps.map((g) => docLabel(g.document)).join(', ')}.`);
        }
      }
    } else {
      const scope = doc ? `${docLabel(doc)} no Brasil` : 'Brasil';
      const count =
        known.length === 0
          ? 'nenhum serviço com leitura'
          : `${up} de ${known.length} serviços no ar`;
      lines.push(`${scope}, leitura de ${stamp}: ${count}.`);
      const problems = known.filter((s) => s.state !== 'OPERATIONAL');
      if (known.length === 0) {
        lines.push('Não dá para dizer se a SEFAZ está no ar.');
      } else if (problems.length === 0) {
        lines.push('Todos os serviços lidos estão operacionais.');
      } else {
        lines.push('Fora do normal:');
        for (const code of UFS) {
          const bad = problems.filter((s) => s.uf === code);
          if (bad.length === 0) continue;
          const docs = bad.map((s) => `${docLabel(s.document)} ${STATE_LABEL[s.state]}`).join(', ');
          lines.push(`- SEFAZ-${code}: ${docs}`);
        }
      }
      if (noData.length > 0) {
        const missing = DOCS.map((d) => ({
          document: d,
          ufs: UFS.filter((u) => noData.some((s) => s.document === d && s.uf === u)),
        })).filter((gap) => gap.ufs.length > 0);
        lines.push(`Sem dados (não dá para dizer se estão no ar): ${unreadText(missing, null)}.`);
      }
    }

    if (!uf && gaps.length > 0) {
      lines.push(`Sem leitura agora (não dá para dizer se estão no ar): ${unreadText(gaps, uf)}.`);
    }

    const late = freshnessNote(snapshot.generatedAt, now);
    const inWindow = inSvrsMaintenance(now);
    const svrsFailing = services.some((s) => s.authorizer === 'SVRS' && s.state !== 'OPERATIONAL');
    const maintenance = inWindow || svrsFailing ? await readMaintenance(ctx.data) : null;
    for (const note of [maintenanceNote(services, maintenance, now), late])
      if (note) lines.push(note);
    lines.push(`Mais detalhes: ${page}`);

    const listed = uf ? services : services.filter((s) => s.state !== 'OPERATIONAL');
    return text(lines.join('\n'), {
      generatedAt: snapshot.generatedAt,
      stale: late !== null,
      uf,
      document: doc,
      total: known.length,
      up,
      noData: noData.length,
      unread: gaps,
      svrsMaintenanceNow: inWindow && windowStatus(maintenance, now).status !== 'clear',
      services: listed.map(serviceData),
      page,
    });
  },
};

interface IncidentGroup {
  authorizer: string;
  document: string;
  state: State;
  start: string;
  end: string | null;
  /** Desde quando o serviço não é lido: ninguém viu se ele voltou. */
  lastReadAt?: string;
  ufs: string[];
}

/** Junta os trechos do mesmo autorizador e documento que caíram e voltaram (ou sumiram) juntos. */
export function groupIncidents(runs: readonly IncidentRun[]): IncidentGroup[] {
  const groups = new Map<string, IncidentGroup>();
  for (const run of runs) {
    const { document, uf } = splitId(run.id);
    const key = [
      run.authorizer,
      document,
      run.state,
      run.start,
      run.end ?? '',
      run.lastReadAt ?? '',
    ].join('|');
    const group = groups.get(key);
    if (group) group.ufs.push(uf);
    else
      groups.set(key, {
        authorizer: run.authorizer,
        document,
        state: run.state,
        start: run.start,
        end: run.end,
        ...(run.lastReadAt !== undefined ? { lastReadAt: run.lastReadAt } : {}),
        ufs: [uf],
      });
  }
  return [...groups.values()]
    .map((g) => ({ ...g, ufs: [...g.ufs].sort() }))
    .sort((a, b) => b.start.localeCompare(a.start));
}

/**
 * "sem leitura desde 09:20 (20 min até ali)": o serviço sumiu da leitura no meio da queda,
 * então nem "em andamento" nem a hora da volta seriam verdade. O dia só vai quando não é o
 * do começo.
 */
function unreadSince(start: number, lastReadAt: string): string {
  const at = Date.parse(lastReadAt);
  const [day, hour] = brasilia(at).split(', ');
  const when = brasilia(start).startsWith(`${day},`) ? hour : brasilia(at);
  return `sem leitura desde ${when}${at > start ? ` (${duration(at - start)} até ali)` : ''}`;
}

const MAX_INCIDENTS = 40;
const MAX_LATE = 6;

const listIncidents: Tool = {
  name: 'list_sefaz_incidents',
  title: 'Ocorrências da SEFAZ',
  description:
    'Lista as quedas e instabilidades da SEFAZ registradas pelo Monitor SEFAZ, com início, fim e ' +
    'duração, das mais recentes para as mais antigas. Filtra por UF, documento e período (até 90 ' +
    'dias). "Sem leitura desde" quer dizer que o monitor deixou de ler o serviço durante a queda e ' +
    'não sabe se ele voltou. ' +
    'Serve para "a SEFAZ-MT caiu hoje?" ou "quanto tempo a NF-e de SP ficou fora esta semana?".',
  inputSchema: {
    type: 'object',
    properties: {
      uf: UF_PROPERTY,
      document: DOC_PROPERTY,
      days: {
        type: 'integer',
        minimum: 1,
        maximum: 90,
        default: 7,
        description: 'Quantos dias para trás olhar. Padrão: 7.',
      },
      ongoingOnly: {
        type: 'boolean',
        default: false,
        description: 'Só as ocorrências que ainda não terminaram.',
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Ocorrências da SEFAZ', ...READ_ONLY },
  async run(args, ctx) {
    const uf = optionalUf(args);
    const doc = optionalDoc(args);
    const days = optionalInt(args, 'days', 7, 1, 90);
    const ongoingOnly = optionalBool(args, 'ongoingOnly') ?? false;
    const [archive, snapshot] = await Promise.all([
      ctx.data.incidents(),
      // Só para dizer o que não é lido: sem o status, a resposta sai sem essa parte.
      ctx.data.status().catch(() => null),
    ]);
    const now = ctx.now();
    const from = now - days * 86_400_000;
    const runs = archive.runs.filter((run) => {
      const { document, uf: runUf } = splitId(run.id);
      if (uf && runUf !== uf) return false;
      if (doc && document !== doc) return false;
      if (run.end === null) return true;
      if (ongoingOnly) return false;
      return Date.parse(run.end) >= from;
    });
    const groups = groupIncidents(runs);
    const gaps = snapshot && (uf || doc) ? unreadIn(snapshot.services, uf, doc) : [];
    const since = Date.parse(archive.since);
    const covered = Number.isNaN(since) ? from : Math.max(from, since);
    const recent = days === 1 ? 'no último dia' : `nos últimos ${days} dias`;
    const period =
      covered > from
        ? `desde ${brasilia(covered)} (o registro começa aí; ${days === 1 ? 'foi pedido 1 dia' : `foram pedidos ${days} dias`})`
        : recent;
    const staleNote = freshnessNote(archive.updatedAt, now);
    const lastRead = Date.parse(archive.updatedAt);
    // Com a coleta parada, o registro só vale até a última leitura.
    const until = staleNote ? ` até a última leitura, de ${readingDate(archive.updatedAt)}` : '';
    const late = Object.entries(archive.readSince ?? {}).filter(([id, at]) => {
      const service = splitId(id);
      return (
        (!uf || service.uf === uf) && (!doc || service.document === doc) && Date.parse(at) > covered
      );
    });
    const nothingRead = doc !== null && gaps.some((g) => g.ufs.length === (uf ? 1 : UFS.length));
    const scope = [doc ? docLabel(doc) : null, uf ? `SEFAZ-${uf}` : null]
      .filter(Boolean)
      .join(' na ');
    const where = scope ? ` (${scope})` : '';
    const lines: string[] = [];
    const page = `${ctx.data.siteUrl}ocorrencias/`;

    if (groups.length === 0 && nothingRead) {
      lines.push(
        `Sem leitura${where} agora: não dá para afirmar que não houve queda. Nada registrado ${period}${until}.`
      );
    } else if (groups.length === 0 && ongoingOnly) {
      const when = staleNote ? ` na última leitura, de ${readingDate(archive.updatedAt)}` : '';
      lines.push(`Nenhuma ocorrência em andamento${where}${when}.`);
    } else if (groups.length === 0 && staleNote && !(lastRead >= from)) {
      lines.push(
        `Não dá para dizer se houve queda${where} ${recent}: o monitor não leu nada nesse período.`
      );
    } else if (groups.length === 0) {
      lines.push(
        staleNote
          ? `Nada registrado${where} ${period}${until}.`
          : `Nenhuma queda ou instabilidade registrada${where} ${period}.`
      );
    } else {
      const title = ongoingOnly
        ? `Em andamento${where}`
        : `Quedas e instabilidades${where} ${period}`;
      lines.push(
        `${title}: ${groups.length} ${groups.length === 1 ? 'ocorrência' : 'ocorrências'}, da mais recente para a mais antiga.`
      );
      for (const g of groups.slice(0, MAX_INCIDENTS)) {
        const start = Date.parse(g.start);
        // "no MT (MT)" repetia a UF: os estados só vão entre parênteses quando o
        // autorizador atende mais de um (SVRS, SVAN, ...).
        const where =
          g.ufs.length === 1 && g.ufs[0] === g.authorizer
            ? g.authorizer
            : `${g.authorizer} (${g.ufs.join(', ')})`;
        const what = `${docLabel(g.document)} ${STATE_LABEL[g.state]} no ${where}`;
        if (g.lastReadAt !== undefined) {
          lines.push(`- ${what}: desde ${brasilia(start)}, ${unreadSince(start, g.lastReadAt)}`);
        } else if (g.end === null) {
          const state =
            staleNote && !Number.isNaN(lastRead)
              ? `sem fim registrado até a última leitura (${duration(lastRead - start)})`
              : `em andamento há ${duration(now - start)}`;
          lines.push(`- ${what}: desde ${brasilia(start)}, ${state}`);
        } else {
          const end = Date.parse(g.end);
          lines.push(
            `- ${what}: de ${brasilia(start)} a ${brasilia(end)} (${duration(end - start)})`
          );
        }
      }
      if (groups.length > MAX_INCIDENTS) {
        lines.push(`E mais ${groups.length - MAX_INCIDENTS}; use um filtro para ver menos.`);
      }
    }
    if (staleNote) lines.push(staleNote);
    if (gaps.length > 0 && !nothingRead) {
      lines.push(`Sem leitura agora, então podem faltar quedas: ${unreadText(gaps, uf)}.`);
    }
    if (late.length > 0) {
      const list = late
        .slice(0, MAX_LATE)
        .map(([id, at]) => {
          const s = splitId(id);
          return `${docLabel(s.document)} em ${s.uf} desde ${brasilia(Date.parse(at))}`;
        })
        .join('; ');
      const more = late.length - MAX_LATE;
      lines.push(`Lidos há menos tempo: ${list}${more > 0 ? `; e mais ${more}` : ''}.`);
    }
    lines.push('Horários de Brasília.');
    lines.push(`Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: archive.updatedAt,
      stale: staleNote !== null,
      days,
      coveredFrom: new Date(covered).toISOString(),
      unread: gaps,
      uf,
      document: doc,
      incidents: groups.slice(0, MAX_INCIDENTS),
      total: groups.length,
      page,
    });
  },
};

/** Quantos dias para trás a disponibilidade pode olhar: o arquivo diário guarda 200. */
const MAX_UPTIME_DAYS = 180;

/** "2026-12-05" → "05/12/2026". */
const dayText = (day: string) => day.split('-').reverse().join('/');

/** "2026-11" → "11/2026". */
const monthText = (month: string) => month.split('-').reverse().join('/');

function optionalMonth(args: Record<string, unknown>, current: string): string | null {
  const raw = args.month;
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) {
    throw new ToolInputError('"month" precisa ser um mês no formato AAAA-MM, como "2026-11".');
  }
  if (raw > current) {
    throw new ToolInputError(`O mês ${monthText(raw)} ainda não começou.`);
  }
  return raw;
}

const getUptime: Tool = {
  name: 'get_sefaz_uptime',
  title: 'Disponibilidade da SEFAZ',
  description:
    'Disponibilidade da SEFAZ em porcentagem, medida pelo Monitor SEFAZ, num mês ou nos últimos ' +
    'dias (até 180), com as leituras no ar e no total. Filtra por UF e documento. Sem período, vale ' +
    'o mês corrente. Serve para "qual foi a disponibilidade da NF-e de MT em novembro?". Para o ' +
    'horário de cada queda, use list_sefaz_incidents.',
  inputSchema: {
    type: 'object',
    properties: {
      uf: UF_PROPERTY,
      document: DOC_PROPERTY,
      month: {
        type: 'string',
        pattern: '^\\d{4}-(0[1-9]|1[0-2])$',
        description: 'Um mês, no formato AAAA-MM, por exemplo "2026-11". Não combina com "days".',
      },
      days: {
        type: 'integer',
        minimum: 1,
        maximum: MAX_UPTIME_DAYS,
        description: 'Os últimos N dias, contando hoje. Não combina com "month".',
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Disponibilidade da SEFAZ', ...READ_ONLY },
  async run(args, ctx) {
    const uf = optionalUf(args);
    const doc = optionalDoc(args);
    const filter = { uf, document: doc };
    const now = ctx.now();
    const today = dayOf(now);
    const currentMonth = today.slice(0, 7);
    const asked = optionalMonth(args, currentMonth);
    const days =
      args.days === undefined || args.days === null
        ? null
        : optionalInt(args, 'days', 1, 1, MAX_UPTIME_DAYS);
    if (asked && days !== null) throw new ToolInputError('Use "month" ou "days", não os dois.');
    const month = days === null ? (asked ?? currentMonth) : null;

    // Mês fechado: o relatório fixo. Ele sai nas primeiras horas do mês seguinte; até
    // lá, ou se o arquivo não abrir, os contadores diários respondem.
    const reports =
      month !== null && month < currentMonth
        ? await ctx.data.monthlyReports().then(
            (value) => ({ value }),
            (error: unknown) => ({ error })
          )
        : null;
    const report =
      reports && 'value' in reports ? reports.value.find((r) => r.month === month) : undefined;
    let totals: UptimeTotals;
    let updatedAt: string | null = null;
    let staleNote: string | null = null;
    if (report) {
      totals = fromReport(report, filter);
    } else {
      const daily = await ctx.data.uptimeDaily();
      const from = month ? `${month}-01` : firstOfLastDays(now, days ?? 1);
      const to = month ? `${month}-31` : today;
      totals = sumDaily(daily, from, to, filter);
      updatedAt = daily.updatedAt;
      // O período que acabou antes da última leitura está completo, por mais velha que ela seja.
      const lastRead = Date.parse(updatedAt);
      if (Number.isNaN(lastRead) || dayOf(lastRead) <= to) {
        staleNote = freshnessNote(updatedAt, now);
      }
      // Sem o relatório não dá para dizer que o mês não tem registro.
      if (totals.uptime[1] === 0 && reports && 'error' in reports) throw reports.error;
    }

    const scope = [doc ? docLabel(doc) : null, uf ? `SEFAZ-${uf}` : null]
      .filter(Boolean)
      .join(' na ');
    const where = scope || 'Todas as SEFAZ e todos os documentos';
    const period = month
      ? `em ${monthText(month)}${month === currentMonth ? ' (mês em andamento)' : ''}`
      : days === 1
        ? 'hoje'
        : `nos últimos ${days} dias, contando hoje`;
    const page = `${ctx.data.siteUrl}relatorios/${report ? `${report.month}/` : ''}`;
    const [up, total] = totals.uptime;
    const lines: string[] = [];

    if (total === 0) {
      lines.push(
        `Sem leitura (${where}) ${period}: o monitor não tem o dado, então não dá para dizer que ` +
          'o serviço ficou no ar nem que caiu.'
      );
      if (reports && 'value' in reports && !report && reports.value.length > 0) {
        const known = reports.value.map((r) => r.month).sort();
        lines.push(
          `Há relatório de ${monthText(known[0]!)} a ${monthText(known[known.length - 1]!)}.`
        );
      }
    } else {
      lines.push(
        `${where} ${period}: ${percentText(totals.uptime)} de disponibilidade ` +
          `(${up} leituras no ar de ${total}).`
      );
      if (totals.firstDay && totals.lastDay) {
        const count =
          totals.days === null
            ? ''
            : `: ${totals.days} ${totals.days === 1 ? 'dia' : 'dias'} com dado`;
        lines.push(`Leituras de ${dayText(totals.firstDay)} a ${dayText(totals.lastDay)}${count}.`);
      }
      if (!doc) {
        lines.push('Por documento:');
        for (const [document, c] of [...totals.byDocument].sort(
          ([a], [b]) => docRank(a) - docRank(b)
        )) {
          lines.push(`- ${docLabel(document)}: ${percentText(c)} (${c[0]} de ${c[1]})`);
        }
        const unread = DOCS.filter((d) => !totals.byDocument.has(d));
        if (unread.length > 0) lines.push(`Sem leitura: ${unread.map(docLabel).join(', ')}.`);
      } else if (!uf) {
        const rows = [...totals.byUf].sort(
          ([a, x], [b, y]) => x[0] / x[1] - y[0] / y[1] || a.localeCompare(b)
        );
        lines.push(
          `Por UF, da menor para a maior: ${rows.map(([u, c]) => `${u} ${percentText(c)}`).join(', ')}.`
        );
        const unread = UFS.filter((u) => !totals.byUf.has(u));
        if (unread.length > 0) lines.push(`Sem leitura: ${unread.join(', ')}.`);
      }
    }

    // O relatório conta as ocorrências por UF, somando os documentos.
    const incidents = !report
      ? null
      : uf
        ? (report.ufs.find((row) => row.uf === uf)?.incidents ?? null)
        : report.incidentCount;
    if (report && incidents !== null && total > 0) {
      const since = Date.parse(report.incidentsSince ?? '');
      lines.push(
        `Ocorrências que começaram no mês ${uf ? `na SEFAZ-${uf}` : 'no Brasil'}, somando todos os ` +
          `documentos: ${incidents}` +
          (Number.isNaN(since) ? '.' : ` (o registro delas começa em ${brasilia(since)}).`)
      );
    }
    lines.push(
      'No ar inclui a contingência (SVC). Leitura sem dado não entra na conta. Dias no horário de Brasília.',
      ...(updatedAt ? [`Contagem até ${readingDate(updatedAt)}.`] : []),
      ...(staleNote ? [staleNote] : []),
      `Mais detalhes: ${page}`
    );
    const counts = (map: Map<string, UptimeCount>) =>
      Object.fromEntries(
        [...map].map(([key, c]) => [key, { percent: percent(c), up: c[0], total: c[1] }])
      );
    return text(lines.join('\n'), {
      uf,
      document: doc,
      month,
      days,
      percent: percent(totals.uptime),
      up,
      total,
      firstDay: totals.firstDay,
      lastDay: totals.lastDay,
      daysWithData: totals.days,
      byDocument: counts(totals.byDocument),
      byUf: counts(totals.byUf),
      incidentsAllDocuments: incidents,
      source: report ? 'monthly-reports' : 'uptime-daily',
      updatedAt,
      stale: staleNote !== null,
      page,
    });
  },
};

/** Até quantos dias atrás uma data de produção ainda é novidade. */
const RECENT_DAYS = 30;

const HOW_TO_READ =
  'Como ler: as datas são as previstas na Nota Técnica, e o portal pode adiar por aviso. ' +
  '"Rejeições citadas" inclui regras que já valiam. "Mexe em imposto ou valor" não diz quanto custa: ' +
  'isso depende do emitente.';

const CATEGORY_LABEL = {
  'technical-note': 'Nota Técnica',
  'technical-report': 'Informe Técnico',
  legislation: 'Legislação',
  news: 'Notícia',
} as const;

/** Tamanho do resumo na lista de notícias. */
const MAX_SUMMARY = 200;

const listNews: Tool = {
  name: 'list_sefaz_news',
  title: 'Notícias da SEFAZ',
  description:
    'Últimas publicações oficiais sobre documentos fiscais eletrônicos: Notas Técnicas, Informes ' +
    'Técnicos, Ajustes SINIEF, notícias da Receita e os avisos do portal do BP-e. Busca por ' +
    'palavra no título e no resumo, e filtra por documento, tipo, período e reforma tributária. ' +
    'Para prazos e impacto das mudanças, use list_sefaz_changes.',
  inputSchema: {
    type: 'object',
    properties: {
      document: DOC_PROPERTY,
      category: {
        type: 'string',
        enum: Object.keys(CATEGORY_LABEL),
        description:
          'technical-note (Nota Técnica), technical-report (Informe Técnico), legislation (Ajuste SINIEF e afins) ou news (notícias e avisos dos portais).',
      },
      query: {
        type: 'string',
        maxLength: MAX_QUERY,
        description: 'Palavras que precisam aparecer, sem diferenciar acento. Ex.: "embarque".',
      },
      taxReform: {
        type: 'boolean',
        description: 'true traz só o que trata da reforma tributária (IBS, CBS, split payment).',
      },
      days: {
        type: 'integer',
        minimum: 1,
        maximum: 730,
        description: 'Só o que foi publicado nos últimos dias. Sem ele, sem limite de data.',
      },
      limit: {
        type: 'integer',
        minimum: 1,
        maximum: 30,
        default: 10,
        description: 'Quantas publicações trazer. Padrão: 10.',
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Notícias da SEFAZ', ...READ_ONLY },
  async run(args, ctx) {
    const doc = optionalDoc(args);
    const limit = optionalInt(args, 'limit', 10, 1, 30);
    const category = optionalChoice(args, 'category', CATEGORY_LABEL);
    const taxReform = optionalBool(args, 'taxReform');
    const words = fold(optionalText(args, 'query') ?? '')
      .split(/\s+/)
      .filter(Boolean);
    const days =
      args.days === undefined || args.days === null ? null : optionalInt(args, 'days', 1, 1, 730);
    const now = ctx.now();
    const from = days === null ? null : dayOf(now - days * 86_400_000);
    const file = await ctx.data.news();
    const staleNote = newsFreshnessNote(file.updatedAt, now);
    const found = file.items.filter((n) => {
      if (doc && !noteFor(n, doc)) return false;
      if (category && n.category !== category) return false;
      if (taxReform !== null && (n.taxReform ?? false) !== taxReform) return false;
      if (from && dateOf(n) < from) return false;
      return hasWords(n, words);
    });
    const items = found.slice(0, limit);
    const page = `${ctx.data.siteUrl}noticias/`;
    const lines =
      items.length === 0
        ? ['Nenhuma publicação com esse filtro.']
        : [`${found.length} publicações, da mais recente para a mais antiga:`];
    for (const n of items) {
      const label = CATEGORY_LABEL[n.category as keyof typeof CATEGORY_LABEL] ?? n.category;
      const current = n.rollout?.at(-1);
      const when = current
        ? ` · homologação: ${current.homologation ?? 'sem data'}, produção: ${current.production ?? 'sem data'}`
        : '';
      lines.push(
        `- ${n.publishedAt ?? `sem data, vista em ${n.firstSeenAt.slice(0, 10)}`} · ${label} · ${n.source}: ${portalText(n.title, 200)}${when}${n.link ? ` (${n.link})` : ''}`
      );
      // Numa busca, o trecho que casou vale mais que o começo do texto.
      const score = (c: string) => words.filter((w) => fold(c).includes(w)).length;
      const hits = (n.note?.changes ?? [])
        .filter((c) => score(c) > 0)
        .sort((a, b) => score(b) - score(a));
      const summary = n.summary ?? (hits.length > 0 ? hits : (n.note?.changes ?? [])).join('; ');
      if (summary) lines.push(`  ${portalText(summary, MAX_SUMMARY)}`);
    }
    if (found.length > items.length) {
      lines.push(`E mais ${found.length - items.length}; aumente "limit" ou filtre.`);
    }
    if (staleNote) lines.push(staleNote);
    lines.push(`Mais publicações: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
      stale: staleNote !== null,
      total: found.length,
      items: items.map((n) => ({
        title: portalText(n.title, 200),
        date: dateOf(n),
        category: n.category,
        source: n.source,
        documents: n.documents,
        link: n.link,
        taxReform: n.taxReform ?? false,
      })),
      page,
    });
  },
};

const listChanges: Tool = {
  name: 'list_sefaz_changes',
  title: 'Mudanças previstas',
  description:
    'O que vai mudar e quando: as Notas Técnicas que entram em homologação ou em produção nos ' +
    'próximos dias, com o que cada uma muda, os eventos, as rejeições e em que ela mexe. Serve para ' +
    '"o que entra em produção nos próximos 2 meses?", "tem mudança que pode quebrar a minha ' +
    'integração do BP-e?" e "o que muda na NF-e?". Traz também as sem data marcada e as que ' +
    'entraram há pouco, e as datas em que a emissão do BP-e passa a ser obrigatória. As datas são ' +
    'lidas para todos os documentos; o que cada NT muda, os eventos e as rejeições, só para o ' +
    'BP-e. Quando um aviso posterior do portal mexe nas datas de uma NT, a resposta avisa.',
  inputSchema: {
    type: 'object',
    properties: {
      days: {
        type: 'integer',
        minimum: 1,
        maximum: 730,
        default: 60,
        description: 'Quantos dias para a frente olhar. Padrão: 60.',
      },
      document: { ...DOC_PROPERTY, description: `${DOC_PROPERTY.description} Padrão: todos.` },
      impact: {
        type: 'string',
        enum: Object.keys(IMPACT_LABEL),
        description:
          'Só o que mexe em: event (eventos), layout (campos do XML), validation (regras que rejeitam) ou tax (imposto ou valor). Só o BP-e tem essa leitura.',
      },
      note: {
        type: 'string',
        maxLength: MAX_QUERY,
        description: 'Número de uma Nota Técnica, como "2026.006", para ver tudo dela.',
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Mudanças previstas', ...READ_ONLY },
  async run(args, ctx) {
    const days = optionalInt(args, 'days', 60, 1, 730);
    const impact = optionalChoice<Impact>(args, 'impact', IMPACT_LABEL);
    const document = optionalDoc(args);
    const asked = optionalText(args, 'note');
    const wanted = asked === null ? null : (notesIn(asked)[0] ?? asked.trim());
    const file = await ctx.data.news();
    const now = ctx.now();
    const today = dayOf(now);
    const until = dayOf(now + days * 86_400_000);
    const recent = dayOf(now - RECENT_DAYS * 86_400_000);
    const all = latestChanges(file.items).filter((c) => !document || noteFor(c.item, document));
    const page = `${ctx.data.siteUrl}${document === 'BPe' ? 'bpe' : 'agenda'}/`;
    const staleNote = newsFreshnessNote(file.updatedAt, now);

    if (wanted) {
      const found = all.filter((c) => c.number === wanted);
      if (found.length === 0) {
        throw new ToolInputError(
          `Nota Técnica "${wanted}" sem prazo lido. As que têm: ${[...new Set(all.map((c) => c.number))].join(', ') || 'nenhuma'}.`
        );
      }
      const lines = found.flatMap((c) => describeChange(c, true, recent));
      if (staleNote) lines.push(staleNote);
      return text([...lines, HOW_TO_READ].join('\n'), {
        updatedAt: file.updatedAt,
        stale: staleNote !== null,
        changes: found.map(changeData),
        page,
      });
    }

    const changes = all.filter((c) => !impact || c.item.note?.impact.includes(impact));
    // As partes de uma NT com data própria também contam, na data delas.
    const rowsOf = (c: Change) => [c.current, ...c.others.filter((row) => row.scope)];
    const dated = (c: Change, test: (date: string | null) => boolean) =>
      rowsOf(c).some((r) => test(rolloutDate(r.production)) || test(rolloutDate(r.homologation)));
    const production = (c: Change) => rolloutDate(c.current.production);
    const byDate = (a: Change, b: Change) =>
      (production(a) ?? '9').localeCompare(production(b) ?? '9');

    const tomorrow = dayOf(now + 86_400_000);
    const inPeriod = changes.filter((c) => dated(c, (d) => within(d, today, until))).sort(byDate);
    const rest = changes.filter((c) => !inPeriod.includes(c));
    const later = rest
      .filter((c) => dated(c, (d) => within(d, tomorrow, '9999-12-31')))
      .sort(byDate);
    const settled = rest.filter((c) => !later.includes(c));
    const undated = settled.filter(
      (c) => !production(c) && !/implantad|n[ãa]o se aplica/i.test(c.current.production ?? '')
    );
    const entered = settled.filter((c) => within(production(c), recent, today)).sort(byDate);

    const br = (day: string) => day.split('-').reverse().join('/');
    const filter = impact ? ` que mexem em ${IMPACT_LABEL[impact]}` : '';
    // Em que a NT mexe só é lido no BP-e: o filtro não pode falar pelos outros documentos.
    const covered = impact ? 'BPe' : document;
    const lines: string[] = [];
    const section = (title: string, list: readonly Change[]) => {
      if (list.length === 0) return;
      lines.push(title, ...list.flatMap((c) => describeChange(c, false, recent)));
    };
    if (all.length === 0) {
      lines.push('Nenhum prazo lido ainda: não dá para afirmar que não há mudança prevista.');
    } else if (inPeriod.length === 0) {
      lines.push(
        `Nenhuma data marcada até ${br(until)} (${days} dias)${filter}, nas Notas Técnicas lidas${covered ? ` (${docLabel(covered)})` : ''}.`
      );
    }
    section(`Com data até ${br(until)} (${days} dias)${filter}:`, inPeriod);
    section('Depois desse período:', later);
    section('Sem data de produção marcada:', undated);
    section(`Com data de produção nos últimos ${RECENT_DAYS} dias:`, entered);
    // Quem filtra por impacto quer as NTs; a obrigatoriedade é de emissão.
    const obligations =
      impact || (document && document !== 'BPe')
        ? []
        : latestObligations(file.items).filter((o) => o.date >= recent);
    if (obligations.length > 0) {
      lines.push('Emissão obrigatória do BP-e (data em vigor, pelo ato mais novo):');
      for (const o of obligations) {
        const mark = o.date <= today ? 'desde' : o.date <= until ? 'no período, em' : 'a partir de';
        lines.push(
          `- ${portalText(o.what, 200)}: ${mark} ${br(o.date)}. ${portalText(o.item.title, 120)}${o.item.link ? ` (${o.item.link})` : ''}`
        );
      }
    }
    if (all.length > 0) lines.push(HOW_TO_READ);
    if (staleNote) lines.push(staleNote);
    lines.push(`Leitura de ${readingDate(file.updatedAt)}. Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
      stale: staleNote !== null,
      until,
      inPeriod: inPeriod.map(changeData),
      later: later.map(changeData),
      undated: undated.map(changeData),
      recent: entered.map(changeData),
      obligations: obligations.map((o) => ({ what: o.what, date: o.date, act: o.item.title })),
      page,
    });
  },
};

/** Aviso de manutenção mais velho que isto já não diz o que vem. */
const NOTICE_DAYS = 60;

const MAINTENANCE = /manuten[çc][ãa]o|parada|paralisa[çc][ãa]o|indisponibilidade/i;

const weekdayFmt = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Sao_Paulo',
});

const getMaintenance: Tool = {
  name: 'get_svrs_maintenance',
  title: 'Manutenção do SVRS',
  description:
    'A janela de manutenção programada do SVRS (Sefaz Virtual do RS, que autoriza documentos de ' +
    'boa parte das UFs): domingos, das 7h às 9h no horário de Brasília. Diz se agora é a janela, ' +
    'quando é a próxima, o que o portal do SVRS diz dela, as paradas anunciadas com data, quais UFs e documentos passam pelo SVRS e o link do calendário para assinar. ' +
    'Traz também os avisos de manutenção ou parada publicados nos últimos 60 dias.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { title: 'Manutenção do SVRS', ...READ_ONLY },
  async run(_args, ctx) {
    const now = ctx.now();
    const { start, end } = nextSvrsMaintenance(now);
    const inWindow = inSvrsMaintenance(now);
    const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;
    const hours = `das ${pad(SVRS_MAINTENANCE.startHour)} às ${pad(SVRS_MAINTENANCE.endHour)}`;
    const calendar = calendarUrl(ctx.data.siteUrl);
    const lines = [
      `O SVRS faz as paradas programadas aos domingos, ${hours} (horário de Brasília). ` +
        'Nem todo domingo tem parada; quando há, ela fica nesse intervalo e costuma ser anunciada no portal do SVRS.',
      inWindow
        ? `Agora é a janela: ${weekdayFmt.format(start)}, ${hours}.`
        : `Próxima janela: ${weekdayFmt.format(start)}, ${hours}.`,
    ];

    const file = await readMaintenance(ctx.data);
    const window = windowStatus(file, now);
    if (window.status === 'clear') {
      lines.push(
        `O portal do SVRS diz que não há manutenção prevista para esse domingo (lido em ${readingDate(window.readAt ?? '')}).`
      );
    } else if (window.status === 'notice') {
      lines.push(
        `O portal do SVRS diz sobre esse domingo: "${window.text}" (lido em ${readingDate(window.readAt ?? '')}).`
      );
    } else {
      lines.push('Sem confirmação do portal do SVRS para esse domingo: vale a janela de sempre.');
    }
    const outages = upcomingOutages(file, now);
    if (outages.length > 0) lines.push('Paradas anunciadas:');
    for (const o of outages) {
      const docs = o.documents.map((d) => docLabel(d)).join(', ');
      lines.push(
        `- ${outageWhen(o)}${docs ? ` · ${docs}` : ''}: ${portalText(o.title, 200)}${o.link ? ` (${o.link})` : ''}`
      );
    }

    // `null`: não deu para ler, o que é diferente de não haver aviso.
    let notices: NewsItem[] | null = null;
    let staleNote: string | null = null;
    try {
      const from = dayOf(now - NOTICE_DAYS * 86_400_000);
      const news = await ctx.data.news();
      staleNote = newsFreshnessNote(news.updatedAt, now);
      notices = news.items.filter(
        (n) =>
          n.category === 'news' &&
          (n.publishedAt ?? n.firstSeenAt) >= from &&
          MAINTENANCE.test(`${n.title} ${n.summary ?? ''}`)
      );
      lines.push(
        notices.length > 0
          ? `Avisos de manutenção ou parada nos últimos ${NOTICE_DAYS} dias:`
          : `Nenhum aviso de manutenção ou parada nos últimos ${NOTICE_DAYS} dias, nas fontes que o monitor lê.`
      );
      for (const n of notices) {
        lines.push(
          `- ${n.publishedAt ?? n.firstSeenAt.slice(0, 10)} · ${n.source}: ${portalText(n.title, 200)}${n.link ? ` (${n.link})` : ''}`
        );
        if (n.summary) lines.push(`  ${portalText(n.summary, 400)}`);
      }
      if (staleNote) lines.push(staleNote);
    } catch {
      lines.push(
        'Não consegui ler os avisos agora: pode haver parada anunciada que não está aqui.'
      );
    }
    lines.push(
      'Os avisos lidos são os do SVRS. O monitor não tem fonte de manutenção programada dos ' +
        'autorizadores próprios, como o BP-e de MG, MS, MT, PR e SP: confirme com a SEFAZ do estado.'
    );

    const byDoc: Record<string, string[]> = {};
    try {
      const snapshot = await ctx.data.status();
      for (const s of snapshot.services) {
        if (s.authorizer !== 'SVRS') continue;
        (byDoc[s.document] ??= []).push(s.uf);
      }
    } catch {
      // Sem o status, a resposta sai sem a lista de UFs.
    }
    const docs = Object.keys(byDoc).sort((a, b) => docRank(a) - docRank(b));
    if (docs.length > 0) {
      lines.push('Passam pelo SVRS:');
      for (const d of docs) lines.push(`- ${docLabel(d)}: ${(byDoc[d] ?? []).sort().join(', ')}`);
    }
    lines.push(`Calendário para assinar no Google Agenda ou no Outlook: ${calendar}`);
    return text(lines.join('\n'), {
      weekday: 'sunday',
      startHour: SVRS_MAINTENANCE.startHour,
      endHour: SVRS_MAINTENANCE.endHour,
      timeZone: 'America/Sao_Paulo',
      inWindow,
      nextStart: new Date(start).toISOString(),
      nextEnd: new Date(end).toISOString(),
      portal: { status: window.status, text: window.text, readAt: window.readAt },
      outages: outages.map((o) => ({
        title: portalText(o.title, 200),
        documents: o.documents,
        date: o.date,
        start: o.start,
        end: o.end,
        link: o.link,
      })),
      svrs: byDoc,
      stale: notices === null ? null : staleNote !== null,
      notices:
        notices?.map((n) => ({
          title: portalText(n.title, 200),
          date: n.publishedAt ?? n.firstSeenAt.slice(0, 10),
          link: n.link,
        })) ?? null,
      calendar,
    });
  },
};

const NFSE_STATUS_LABEL: Record<NfseService['status'], string> = {
  online: 'No ar',
  slow: 'Lenta',
  offline: 'Fora do ar',
};

/** "99,82%", arredondado para baixo, como na página da NFS-e. */
function ratioText(ratio: number): string {
  const pct = Math.floor(ratio * 10_000) / 100;
  return `${pct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

function nfseLine(s: NfseService): string {
  const uptime = [
    ...(s.uptime24h === null ? [] : [`${ratioText(s.uptime24h)} em 24 h`]),
    ...(s.uptime7d === null ? [] : [`${ratioText(s.uptime7d)} em 7 dias`]),
  ];
  const tail = uptime.length > 0 ? `. Disponibilidade: ${uptime.join(', ')}` : '';
  if (s.unread) {
    return `- ${s.name}: Sem leitura na última medição (a falha foi na rede da coleta; não dá para dizer se está no ar)${tail}`;
  }
  const since = s.since === null ? '' : ` desde ${brasilia(Date.parse(s.since))}`;
  const why = s.status !== 'online' && s.detail ? ` (${s.detail})` : '';
  return `- ${s.name}: ${NFSE_STATUS_LABEL[s.status]}${since}${why}${tail}`;
}

const getNfse: Tool = {
  name: 'get_nfse_status',
  title: 'Status da NFS-e Nacional',
  description:
    'Diz se as APIs da NFS-e Nacional (nota fiscal de serviço, padrão nacional) estão no ar: a ' +
    'Sefin Nacional, que emite, e o ADN, que guarda e distribui as notas, com a disponibilidade ' +
    'e as quedas dos últimos 7 dias. Traz também a produção restrita (o ambiente de testes). ' +
    'Não cobre os sistemas próprios das prefeituras.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { title: 'Status da NFS-e Nacional', ...READ_ONLY },
  async run(_args, ctx) {
    const file = await ctx.data.nfse();
    const now = ctx.now();
    const page = `${ctx.data.siteUrl}nfse-nacional/`;
    const production = file.services.filter((s) => s.environment === 'producao');
    const restricted = file.services.filter((s) => s.environment === 'producao-restrita');
    const lines = [`NFS-e Nacional, leitura de ${readingDate(file.measuredAt)} (Brasília):`];
    lines.push(
      ...(production.length > 0
        ? production.map(nfseLine)
        : ['Sem leitura das APIs de produção: não dá para dizer se estão no ar.'])
    );
    if (restricted.length > 0) {
      lines.push('Produção restrita (ambiente de testes):', ...restricted.map(nfseLine));
    }
    if (file.incidents?.length === 0) {
      lines.push('Nenhuma queda registrada em produção nos últimos 7 dias.');
    } else if (file.incidents) {
      lines.push('Quedas em produção nos últimos 7 dias:');
      for (const i of file.incidents) {
        const start = Date.parse(i.start);
        const span =
          i.end === null
            ? 'sem fim registrado até a última leitura'
            : `até ${brasilia(Date.parse(i.end))} (${duration(Date.parse(i.end) - start)})`;
        lines.push(`- ${i.name}: de ${brasilia(start)} ${span}${i.detail ? `: ${i.detail}` : ''}`);
      }
    }
    const late = freshnessNote(file.measuredAt, now);
    if (late) lines.push(late);
    lines.push(
      'O monitor mede se as APIs respondem e não emite nota. Os sistemas próprios das ' +
        'prefeituras não entram nesta leitura.',
      `Mais detalhes: ${page}`
    );
    return text(lines.join('\n'), {
      measuredAt: file.measuredAt,
      stale: late !== null,
      services: file.services.map((s) => ({
        id: s.id,
        name: s.name,
        environment: s.environment,
        // Sem leitura não é fora do ar: a falha foi na rede da coleta.
        status: s.unread ? null : s.status,
        up: s.unread ? null : s.status !== 'offline',
        since: s.unread ? null : s.since,
        detail: s.unread ? null : s.detail,
        uptime24h: s.uptime24h,
        uptime7d: s.uptime7d,
      })),
      incidents: file.incidents,
      page,
    });
  },
};

/** A lista de adesão é conferida semanalmente, como no site. */
const NFSE_LIST_STALE_MS = 21 * 24 * 60 * 60_000;

const municipalityName = (name: string): string =>
  fold(name)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const listDay = (date: string): string => date.split('-').reverse().join('/');

function municipalityOperation(status: NfseMunicipalityStatus, date: string | null, today: string) {
  const started = date !== null && date <= today;
  if (status === 'inactive') {
    return {
      operating: false,
      operatingSince: null,
      answer:
        'Ainda não; o convênio foi assinado, mas está não ativo na lista.' +
        (date ? ` O início ${started ? 'estava' : 'está'} previsto para ${listDay(date)}.` : ''),
    };
  }
  if (date === null) {
    return {
      operating: true,
      operatingSince: null,
      answer: 'Sim, mas a lista não diz desde quando.',
    };
  }
  return started
    ? { operating: true, operatingSince: date, answer: `Sim, desde ${listDay(date)}.` }
    : {
        operating: false,
        operatingSince: null,
        answer: `Ainda não. Início previsto para ${listDay(date)}.`,
      };
}

const findNfseMunicipality: Tool = {
  name: 'find_nfse_municipality',
  title: 'Adesão do município à NFS-e Nacional',
  description:
    'Busca o nome exato do município, com ou sem acento, na lista oficial de convênios da NFS-e Nacional. ' +
    'Diz se aderiu, se já opera, desde quando e se habilitou o emissor nacional. Sem UF, traz todos os ' +
    'municípios homônimos; não confunda adesão com operação nem emissor não habilitado com falha.',
  inputSchema: {
    type: 'object',
    properties: {
      name: { type: 'string', description: 'Nome completo do município, por exemplo "Bom Jesus".' },
      uf: UF_PROPERTY,
    },
    required: ['name'],
    additionalProperties: false,
  },
  annotations: { title: 'Adesão do município à NFS-e Nacional', ...READ_ONLY },
  async run(args, ctx) {
    const name = optionalText(args, 'name');
    if (name === null || municipalityName(name).length < 2) {
      throw new ToolInputError('Informe o nome do município, com pelo menos duas letras.');
    }
    const uf = optionalUf(args);
    const file = await ctx.data.nfseMunicipalities();
    const today = dayOf(ctx.now());
    const query = municipalityName(name);
    const matches = Object.entries(file.ufs)
      .filter(([state]) => uf === null || state === uf)
      .flatMap(([state, rows]) =>
        rows
          .filter(([municipality]) => municipalityName(municipality) === query)
          .map(([municipality, status, date]) => ({
            name: municipality,
            uf: state,
            status,
            agreementDate: date,
            issuerEnabled: status === 'issuer',
            ...municipalityOperation(status, date, today),
          }))
      )
      .sort((a, b) => a.uf.localeCompare(b.uf));
    const stale = ctx.now() - Date.parse(file.checkedAt) > NFSE_LIST_STALE_MS;
    const lines = [
      `Lista oficial de municípios conveniados, de ${listDay(file.listDate)}, conferida em ${readingDate(file.checkedAt)} (Brasília).`,
    ];
    if (stale)
      lines.push(
        'Atenção: o monitor não consegue conferir a lista há mais de 21 dias; ela pode ter mudado.'
      );
    if (matches.length === 0) {
      lines.push(
        `Nenhum município com o nome "${portalText(name, MAX_QUERY)}"${uf === null ? '' : ` em ${uf}`} na lista oficial.`,
        'Confira a escrita e a UF. A ausência de resultado não comprova a situação de adesão ou emissão.'
      );
    } else {
      for (const item of matches) {
        lines.push(
          `- ${item.name} (${item.uf}): aderiu ao convênio. Em operação: ${item.answer} ` +
            `Emissor nacional ${item.issuerEnabled ? 'habilitado' : 'não habilitado'} pelo município.`
        );
      }
    }
    const page = `${ctx.data.siteUrl}nfse-nacional/#municipios`;
    lines.push(`Fonte: ${file.sourceUrl}`, `Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      listDate: file.listDate,
      checkedAt: file.checkedAt,
      sourceUrl: file.sourceUrl,
      stale,
      matches: matches.map(({ answer: _answer, ...item }) => ({ ...item, adhered: true })),
      page,
    });
  },
};

/** Até quantos dias atrás a linha do tempo olha, sem o parâmetro. */
const TIMELINE_DAYS = 90;

/** Quantas publicações a linha do tempo traz: o feed guarda 200, e a resposta passaria de 100 KB. */
const MAX_TIMELINE_ITEMS = 60;

/** Quantas NTs sem tabela de datas são citadas pelo nome. */
const MAX_UNREAD_NOTES = 8;

const getTimeline: Tool = {
  name: 'get_sefaz_timeline',
  title: 'Linha do tempo de um assunto',
  description:
    'O que saiu sobre um assunto e quando: as publicações de um documento fiscal e as da reforma ' +
    'tributária que não citam documento, agrupadas pela Nota Técnica do título e em ordem de data, ' +
    'cada uma com a fonte, o tipo (ato, Nota Técnica, Informe Técnico, aviso do portal ou notícia) ' +
    'e o link. As datas de homologação e produção vêm com a NT de onde foram lidas, e o ' +
    'aviso posterior do portal que mexe nelas, quando há. ' +
    'Serve para "o que saiu sobre a NT 2026.004 do BP-e?" e "o que foi publicado sobre o adiamento ' +
    'da reforma?". Não diz o que está em vigor: ao responder, cite as publicações e as datas.',
  inputSchema: {
    type: 'object',
    properties: {
      document: {
        ...DOC_PROPERTY,
        description: `${DOC_PROPERTY.description} Padrão: BPe, ou todos quando há "note".`,
      },
      note: {
        type: 'string',
        maxLength: MAX_QUERY,
        description: 'Número de uma Nota Técnica, como "2026.004": só o que a cita.',
      },
      query: {
        type: 'string',
        maxLength: MAX_QUERY,
        description: 'Palavras que precisam aparecer, sem diferenciar acento. Ex.: "adiamento".',
      },
      days: {
        type: 'integer',
        minimum: 1,
        maximum: 730,
        default: TIMELINE_DAYS,
        description: `Quantos dias para trás olhar. Padrão: ${TIMELINE_DAYS}.`,
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'Linha do tempo de um assunto', ...READ_ONLY },
  async run(args, ctx) {
    const askedDoc = optionalDoc(args);
    const days = optionalInt(args, 'days', TIMELINE_DAYS, 1, 730);
    const rawNote = optionalText(args, 'note');
    const note = rawNote === null ? null : notesIn(rawNote)[0];
    if (note === undefined) {
      throw new ToolInputError('"note" precisa ser o número de uma Nota Técnica, como "2026.004".');
    }
    // O número da NT já diz o assunto: sem o documento, vale o que a cita em qualquer um.
    const document = askedDoc ?? (note === null ? 'BPe' : null);
    const about = document === null ? DOCS : [document];
    const query = optionalText(args, 'query');
    const words = fold(query ?? '')
      .split(/\s+/)
      .filter(Boolean);
    const file = await ctx.data.news();
    const now = ctx.now();
    const staleNote = newsFreshnessNote(file.updatedAt, now);
    const from = dayOf(now - days * 86_400_000);
    const matching = file.items.filter(
      (n) =>
        (about.some((d) => noteFor(n, d)) || (n.documents.length === 0 && n.taxReform === true)) &&
        (!note || about.some((d) => citedIn(n, d).includes(note))) &&
        hasWords(n, words)
    );
    const found = matching.filter((n) => dateOf(n) >= from);
    const older = matching.length - found.length;
    const shown = [...found]
      .sort((a, b) => dateOf(b).localeCompare(dateOf(a)))
      .slice(0, MAX_TIMELINE_ITEMS);
    const topics = timeline(shown, note);
    const page = `${ctx.data.siteUrl}noticias/`;
    const subject = [
      document === null ? 'Todos os documentos' : docLabel(document),
      ...(note ? [`NT ${note}`] : []),
      ...(query ? [`"${portalText(query, MAX_QUERY)}"`] : []),
    ].join(', ');
    const lines = [
      found.length === 0
        ? `${subject}: nenhuma publicação nos últimos ${days} dias, nas fontes que o monitor lê.`
        : `${subject}: ${found.length} ${found.length === 1 ? 'publicação' : 'publicações'} nos últimos ${days} dias, da mais antiga para a mais recente em cada assunto.`,
    ];
    if (shown.length < found.length) {
      lines.push(
        `Só as ${shown.length} mais recentes estão aqui. Filtre por "note" ou "query", ou diminua "days".`
      );
    }
    // O número se repete entre os documentos: há uma NT 2026.004 do BP-e e outra do CT-e.
    const docsOf = (n: NewsItem) =>
      document === null && n.documents.length > 0
        ? ` · ${n.documents.map(docLabel).join(', ')}`
        : '';
    for (const t of topics) {
      lines.push(t.note ? `NT ${t.note}:` : 'Sem NT no título:');
      for (const n of t.items) {
        lines.push(
          `- ${n.publishedAt ?? `sem data, vista em ${dateOf(n)}`} · ${kindOf(n)}${docsOf(n)} · ${n.source}: ${portalText(n.title, 200)}${n.link ? ` (${n.link})` : ''}`,
          ...statedDates(n, file.items).map((d) => `  ${portalText(d, 600)}`)
        );
      }
    }
    const unreadNotes = notesWithoutDates(shown, file.items);
    if (unreadNotes.length > 0) {
      const more = unreadNotes.length - MAX_UNREAD_NOTES;
      lines.push(
        `Sem a tabela de datas lida: ${unreadNotes.slice(0, MAX_UNREAD_NOTES).join(', ')}` +
          `${more > 0 ? ` e mais ${more}` : ''}. Veja no link de cada uma.`
      );
    }
    if (older > 0) lines.push(`E mais ${older} antes disso; aumente "days".`);
    lines.push(
      'Esta lista não diz o que está em vigor: confira nas publicações.',
      ...(staleNote ? [staleNote] : []),
      `Leitura de ${readingDate(file.updatedAt)}. Mais publicações: ${page}`
    );
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
      stale: staleNote !== null,
      document,
      note,
      from,
      total: found.length,
      shown: shown.length,
      older,
      notesWithoutDates: unreadNotes,
      topics: topics.map((t) => ({
        note: t.note,
        items: t.items.map((n) => ({
          title: portalText(n.title, 200),
          publishedAt: n.publishedAt,
          firstSeenAt: n.firstSeenAt,
          kind: kindOf(n),
          documents: n.documents,
          source: n.source,
          link: n.link,
          dates: statedDates(n, file.items).map((d) => portalText(d, 600)),
        })),
      })),
      page,
    });
  },
};

export const TOOLS: readonly Tool[] = [
  getStatus,
  listIncidents,
  getUptime,
  listChanges,
  getTimeline,
  listNews,
  getMaintenance,
  getNfse,
  findNfseMunicipality,
];
