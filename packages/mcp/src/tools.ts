import type { DataSource, IncidentRun, NewsItem, ServiceStatus, State } from './data.js';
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
  isUp,
  parseDoc,
  parseUf,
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
  rolloutDate,
  within,
  type Change,
  type Impact,
} from './changes.js';
import { SVRS_MAINTENANCE, inSvrsMaintenance, nextSvrsMaintenance } from './maintenance.js';
import { STRENGTH_LABEL, dateOf, situation, strength } from './situation.js';

/** Leitura mais velha que isso ganha um aviso: a coleta roda a cada 5 minutos. */
export const STALE_AFTER_MS = 20 * 60_000;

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
  limite: 'limit',
  categoria: 'category',
  busca: 'query',
  impacto: 'impact',
  nota: 'note',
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

/** Texto de portal numa linha só, sem caracteres de controle e com tamanho limitado. */
function portalText(value: string, max: number): string {
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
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

function freshnessNote(generatedAt: string, now: number): string | null {
  const at = Date.parse(generatedAt);
  if (Number.isNaN(at)) return null;
  const age = now - at;
  if (age <= STALE_AFTER_MS) return null;
  return `Atenção: a última leitura é de ${duration(age)} atrás; a coleta pode estar atrasada.`;
}

function maintenanceNote(services: readonly ServiceStatus[], now: number): string | null {
  if (!inSvrsMaintenance(now)) return null;
  const hit = services.some((s) => s.authorizer === 'SVRS' && s.state !== 'OPERATIONAL');
  if (!hit) return null;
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
    up: isUp(s.state),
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
    'autoriza pela SVC, a nota sai); Instável (lenta ou com falhas); Indisponível (fora do ar); ' +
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
    const up = services.filter((s) => isUp(s.state)).length;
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
            : `O monitor não tem leitura para ${uf} nesta rodada.`
        );
      } else {
        lines.push(...services.map(serviceLine));
        lines.push(`${up} de ${services.length} no ar.`);
        if (gaps.length > 0) {
          lines.push(`Sem leitura agora: ${gaps.map((g) => docLabel(g.document)).join(', ')}.`);
        }
      }
    } else {
      const scope = doc ? `${docLabel(doc)} no Brasil` : 'Brasil';
      lines.push(`${scope}, leitura de ${stamp}: ${up} de ${services.length} serviços no ar.`);
      const problems = services.filter((s) => s.state !== 'OPERATIONAL');
      if (problems.length === 0) {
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
    }

    if (!uf && gaps.length > 0) {
      lines.push(`Sem leitura agora (não dá para dizer se estão no ar): ${unreadText(gaps, uf)}.`);
    }

    const notes = [maintenanceNote(services, now), freshnessNote(snapshot.generatedAt, now)];
    for (const note of notes) if (note) lines.push(note);
    lines.push(`Mais detalhes: ${page}`);

    const listed = uf ? services : services.filter((s) => s.state !== 'OPERATIONAL');
    return text(lines.join('\n'), {
      generatedAt: snapshot.generatedAt,
      uf,
      document: doc,
      total: services.length,
      up,
      unread: gaps,
      svrsMaintenanceNow: inSvrsMaintenance(now),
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
  ufs: string[];
}

/** Junta os trechos do mesmo autorizador e documento que caíram e voltaram juntos. */
export function groupIncidents(runs: readonly IncidentRun[]): IncidentGroup[] {
  const groups = new Map<string, IncidentGroup>();
  for (const run of runs) {
    const { document, uf } = splitId(run.id);
    const key = [run.authorizer, document, run.state, run.start, run.end ?? ''].join('|');
    const group = groups.get(key);
    if (group) group.ufs.push(uf);
    else
      groups.set(key, {
        authorizer: run.authorizer,
        document,
        state: run.state,
        start: run.start,
        end: run.end,
        ufs: [uf],
      });
  }
  return [...groups.values()]
    .map((g) => ({ ...g, ufs: [...g.ufs].sort() }))
    .sort((a, b) => b.start.localeCompare(a.start));
}

const MAX_INCIDENTS = 40;
const MAX_LATE = 6;

const listIncidents: Tool = {
  name: 'list_sefaz_incidents',
  title: 'Ocorrências da SEFAZ',
  description:
    'Lista as quedas e instabilidades da SEFAZ registradas pelo Monitor SEFAZ, com início, fim e ' +
    'duração, das mais recentes para as mais antigas. Filtra por UF, documento e período (até 90 ' +
    'dias). Serve para "a SEFAZ-MT caiu hoje?" ou "quanto tempo a NF-e de SP ficou fora esta semana?".',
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
    const asked = `${days} ${days === 1 ? 'dia' : 'dias'}`;
    const period =
      covered > from
        ? `desde ${brasilia(covered)} (o registro começa aí; foram pedidos ${asked})`
        : `nos últimos ${asked}`;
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
        `Sem leitura${where} agora: não dá para afirmar que não houve queda. Nada registrado ${period}.`
      );
    } else if (groups.length === 0) {
      lines.push(
        ongoingOnly
          ? `Nenhuma ocorrência em andamento${where}.`
          : `Nenhuma queda ou instabilidade registrada${where} ${period}.`
      );
    } else {
      const title = ongoingOnly
        ? `Em andamento${where}`
        : `Quedas e instabilidades${where} ${period}`;
      lines.push(`${title}: ${groups.length} ocorrência(s), da mais recente para a mais antiga.`);
      for (const g of groups.slice(0, MAX_INCIDENTS)) {
        const start = Date.parse(g.start);
        // "no MT (MT)" repetia a UF: os estados só vão entre parênteses quando o
        // autorizador atende mais de um (SVRS, SVAN, ...).
        const where =
          g.ufs.length === 1 && g.ufs[0] === g.authorizer
            ? g.authorizer
            : `${g.authorizer} (${g.ufs.join(', ')})`;
        const what = `${docLabel(g.document)} ${STATE_LABEL[g.state]} no ${where}`;
        if (g.end === null) {
          lines.push(
            `- ${what}: desde ${brasilia(start)}, em andamento há ${duration(now - start)}`
          );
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
    const days = args.days === undefined ? null : optionalInt(args, 'days', 30, 1, 730);
    const from = days === null ? null : dayOf(ctx.now() - days * 86_400_000);
    const file = await ctx.data.news();
    const dateOf = (n: NewsItem) => n.publishedAt ?? n.firstSeenAt.slice(0, 10);
    const found = file.items.filter((n) => {
      if (doc && !n.documents.includes(doc)) return false;
      if (category && n.category !== category) return false;
      if (taxReform !== null && (n.taxReform ?? false) !== taxReform) return false;
      if (from && dateOf(n) < from) return false;
      const body = fold([n.title, n.summary ?? '', ...(n.note?.changes ?? [])].join(' '));
      return words.every((word) => body.includes(word));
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
    lines.push(`Mais publicações: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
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
    'integração do BP-e?" e "o que mexe em imposto?". Traz também as sem data marcada e as que ' +
    'entraram há pouco, e as datas em que a emissão do BP-e passa a ser obrigatória. Os prazos são ' +
    'lidos só para o BP-e.',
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
      impact: {
        type: 'string',
        enum: Object.keys(IMPACT_LABEL),
        description:
          'Só o que mexe em: event (eventos), layout (campos do XML), validation (regras que rejeitam) ou tax (imposto ou valor).',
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
    const wanted = optionalText(args, 'note')?.replace('_', '.').trim() ?? null;
    const file = await ctx.data.news();
    const now = ctx.now();
    const today = dayOf(now);
    const until = dayOf(now + days * 86_400_000);
    const recent = dayOf(now - RECENT_DAYS * 86_400_000);
    const all = latestChanges(file.items);
    const page = `${ctx.data.siteUrl}bpe/`;

    if (wanted) {
      const found = all.filter((c) => c.number === wanted);
      if (found.length === 0) {
        throw new ToolInputError(
          `Nota Técnica "${wanted}" sem prazo lido. As que têm: ${all.map((c) => c.number).join(', ') || 'nenhuma'}.`
        );
      }
      const lines = found.flatMap((c) => describeChange(c, true));
      return text([...lines, HOW_TO_READ].join('\n'), { changes: found.map(changeData), page });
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
      (c) => !production(c) && !/implantad/i.test(c.current.production ?? '')
    );
    const entered = settled.filter((c) => within(production(c), recent, today)).sort(byDate);

    const br = (day: string) => day.split('-').reverse().join('/');
    const filter = impact ? ` que mexem em ${IMPACT_LABEL[impact]}` : '';
    const lines: string[] = [];
    const section = (title: string, list: readonly Change[]) => {
      if (list.length === 0) return;
      lines.push(title, ...list.flatMap((c) => describeChange(c, false)));
    };
    if (all.length === 0) {
      lines.push('Nenhum prazo lido ainda: não dá para afirmar que não há mudança prevista.');
    } else if (inPeriod.length === 0) {
      lines.push(
        `Nenhuma data marcada até ${br(until)} (${days} dias)${filter}, nas Notas Técnicas do BP-e.`
      );
    }
    section(`Com data até ${br(until)} (${days} dias)${filter}:`, inPeriod);
    section('Depois desse período:', later);
    section('Sem data de produção marcada:', undated);
    section(`Com data de produção nos últimos ${RECENT_DAYS} dias:`, entered);
    // Quem filtra por impacto quer as NTs; a obrigatoriedade é de emissão.
    const obligations = impact ? [] : latestObligations(file.items).filter((o) => o.date >= recent);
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
    lines.push(`Leitura de ${brasilia(Date.parse(file.updatedAt))}. Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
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
    'quando é a próxima, quais UFs e documentos passam pelo SVRS e o link do calendário para assinar. ' +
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

    let notices: NewsItem[] = [];
    try {
      const from = dayOf(now - NOTICE_DAYS * 86_400_000);
      notices = (await ctx.data.news()).items.filter(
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
      svrs: byDoc,
      notices: notices.map((n) => ({
        title: portalText(n.title, 200),
        date: n.publishedAt ?? n.firstSeenAt.slice(0, 10),
        link: n.link,
      })),
      calendar,
    });
  },
};

/** Até quantos dias atrás uma publicação entra como sinal na situação. */
const SIGNAL_DAYS = 30;

const getSituation: Tool = {
  name: 'get_sefaz_situation',
  title: 'O que vale numa data',
  description:
    'O que vale para um documento fiscal numa data: as Notas Técnicas já em produção, as só em ' +
    'homologação e as previstas, a emissão obrigatória em vigor, e as publicações recentes que ' +
    'podem mudar isso, agrupadas por assunto (a NT citada) e da mais forte para a mais fraca: ato ' +
    'publicado, Nota Técnica ou aviso do portal, Informe Técnico, anúncio (notícia de um órgão). ' +
    'Avisa quando um anúncio de adiamento é mais novo que o último ato. Serve para "o que vale ' +
    'para o BP-e em 1º de janeiro?". Os prazos das Notas Técnicas são lidos só para o BP-e.',
  inputSchema: {
    type: 'object',
    properties: {
      document: { ...DOC_PROPERTY, description: `${DOC_PROPERTY.description} Padrão: BPe.` },
      date: {
        type: 'string',
        pattern: '^\\d{4}-\\d{2}-\\d{2}$',
        description: 'A data a olhar, em AAAA-MM-DD. Padrão: hoje, em Brasília.',
      },
      days: {
        type: 'integer',
        minimum: 1,
        maximum: 365,
        default: SIGNAL_DAYS,
        description: `Quantos dias para trás buscar publicações que podem mudar a situação. Padrão: ${SIGNAL_DAYS}.`,
      },
    },
    additionalProperties: false,
  },
  annotations: { title: 'O que vale numa data', ...READ_ONLY },
  async run(args, ctx) {
    const document = optionalDoc(args) ?? 'BPe';
    const days = optionalInt(args, 'days', SIGNAL_DAYS, 1, 365);
    const now = ctx.now();
    const raw = optionalText(args, 'date');
    if (raw !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw)))) {
      throw new ToolInputError('"date" precisa ser uma data em AAAA-MM-DD, como "2027-01-01".');
    }
    const date = raw ?? dayOf(now);
    const file = await ctx.data.news();
    const s = situation(file.items, document, date, dayOf(now - days * 86_400_000));
    const br = (day: string) => day.split('-').reverse().join('/');
    const page = `${ctx.data.siteUrl}bpe/`;
    const lines: string[] = [`${docLabel(document)} em ${br(date)}:`];
    const section = (title: string, list: readonly Change[]) => {
      if (list.length === 0) return;
      lines.push(title, ...list.flatMap((c) => describeChange(c, false)));
    };
    const noRollout =
      s.production.length + s.homologation.length + s.planned.length + s.undated.length === 0;
    if (noRollout) {
      lines.push(
        document === 'BPe'
          ? 'Nenhum prazo de Nota Técnica lido ainda: não dá para afirmar o que está em produção.'
          : 'Os prazos das Notas Técnicas só são lidos para o BP-e.'
      );
    }
    section('Em produção nessa data:', s.production);
    section('Só em homologação nessa data:', s.homologation);
    section('Previstas para depois:', s.planned);
    section('Sem data de produção marcada:', s.undated);
    if (s.obligations.length + s.upcoming.length > 0) {
      lines.push('Emissão obrigatória (pelo ato mais novo):');
      for (const o of [...s.obligations, ...s.upcoming]) {
        const mark = o.date <= date ? 'em vigor desde' : 'a partir de';
        lines.push(
          `- ${portalText(o.what, 200)}: ${mark} ${br(o.date)}. ${portalText(o.item.title, 120)}`
        );
      }
    }
    for (const c of s.conflicts) {
      lines.push(
        `Atenção: "${portalText(c.title, 200)}" (${STRENGTH_LABEL[strength(c)]}, ${dateOf(c)}) fala de adiamento e é mais novo que o último ato. O que está acima pode mudar: confira se já saiu ato ou aviso do portal.`
      );
    }
    if (s.topics.length > 0) {
      lines.push(`Publicações dos últimos ${days} dias que podem mudar isso, por assunto:`);
      for (const t of s.topics) {
        lines.push(`${t.topic ?? 'Outros assuntos'}:`);
        for (const i of t.items) {
          lines.push(
            `- [${STRENGTH_LABEL[strength(i)]}] ${dateOf(i)} ${portalText(i.title, 200)}${i.link ? ` (${i.link})` : ''}`
          );
        }
      }
    }
    lines.push(`Leitura de ${brasilia(Date.parse(file.updatedAt))}. Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: file.updatedAt,
      document,
      date,
      production: s.production.map(changeData),
      homologation: s.homologation.map(changeData),
      planned: s.planned.map(changeData),
      undated: s.undated.map(changeData),
      obligations: s.obligations.map((o) => ({ what: o.what, date: o.date, act: o.item.title })),
      upcoming: s.upcoming.map((o) => ({ what: o.what, date: o.date, act: o.item.title })),
      conflicts: s.conflicts.map((c) => ({
        title: portalText(c.title, 200),
        date: dateOf(c),
        link: c.link,
      })),
      topics: s.topics.map((t) => ({
        topic: t.topic,
        items: t.items.map((i) => ({
          title: portalText(i.title, 200),
          date: dateOf(i),
          strength: STRENGTH_LABEL[strength(i)],
          link: i.link,
        })),
      })),
      page,
    });
  },
};

export const TOOLS: readonly Tool[] = [
  getStatus,
  listIncidents,
  listChanges,
  getSituation,
  listNews,
  getMaintenance,
];
