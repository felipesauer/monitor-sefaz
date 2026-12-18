import type { DataSource, IncidentRun, ServiceStatus, State } from './data.js';
import {
  DOCS,
  STATE_LABEL,
  UFS,
  UF_NAMES,
  brasilia,
  docLabel,
  docRank,
  duration,
  isUp,
  parseDoc,
  parseUf,
  type Doc,
  type Uf,
} from './labels.js';
import { SVRS_MAINTENANCE, inSvrsMaintenance, nextSvrsMaintenance } from './maintenance.js';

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

    if (uf) {
      page = ufPage(ctx.data.siteUrl, uf);
      const scope = doc ? `${docLabel(doc)} na SEFAZ-${uf}` : `SEFAZ-${uf}`;
      lines.push(`${scope} (${UF_NAMES[uf]}), leitura de ${stamp}:`);
      if (services.length === 0) {
        lines.push(
          doc
            ? `O monitor não lê ${docLabel(doc)} em ${uf}: não há fonte pública de status para esse serviço.`
            : `O monitor não tem leitura para ${uf} nesta rodada.`
        );
      } else {
        lines.push(...services.map(serviceLine));
        lines.push(`${up} de ${services.length} no ar.`);
      }
    } else {
      const scope = doc ? `${docLabel(doc)} no Brasil` : 'Brasil';
      lines.push(`${scope}, leitura de ${stamp}: ${up} de ${services.length} serviços no ar.`);
      const problems = services.filter((s) => s.state !== 'OPERATIONAL');
      if (problems.length === 0) {
        lines.push('Todos os serviços monitorados estão operacionais.');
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
    const ongoingOnly = args.ongoingOnly === true;
    const archive = await ctx.data.incidents();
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
    const scope = [doc ? docLabel(doc) : null, uf ? `SEFAZ-${uf}` : null]
      .filter(Boolean)
      .join(' na ');
    const where = scope ? ` (${scope})` : '';
    const lines: string[] = [];
    const page = `${ctx.data.siteUrl}ocorrencias/`;

    if (groups.length === 0) {
      lines.push(
        ongoingOnly
          ? `Nenhuma ocorrência em andamento${where}.`
          : `Nenhuma queda ou instabilidade registrada nos últimos ${days} dias${where}.`
      );
    } else {
      const title = ongoingOnly ? 'Em andamento' : `Últimos ${days} dias`;
      lines.push(
        `${title}${where}: ${groups.length} ocorrência(s), da mais recente para a mais antiga.`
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
    const since = Date.parse(archive.since);
    if (!Number.isNaN(since) && since > from) {
      lines.push(`O registro de ocorrências começa em ${brasilia(since)}.`);
    }
    lines.push('Horários de Brasília.');
    lines.push(`Mais detalhes: ${page}`);
    return text(lines.join('\n'), {
      updatedAt: archive.updatedAt,
      days,
      uf,
      document: doc,
      incidents: groups.slice(0, MAX_INCIDENTS),
      total: groups.length,
      page,
    });
  },
};

const CATEGORY_LABEL: Record<string, string> = {
  'technical-note': 'Nota Técnica',
  'technical-report': 'Informe Técnico',
  legislation: 'Legislação',
  news: 'Notícia',
};

const listNews: Tool = {
  name: 'list_sefaz_news',
  title: 'Notícias da SEFAZ',
  description:
    'Últimas publicações oficiais sobre documentos fiscais eletrônicos que o Monitor SEFAZ ' +
    'acompanha: Notas Técnicas, Informes Técnicos, Ajustes SINIEF e notícias da Receita. ' +
    'Nas Notas Técnicas do BP-e, traz também a data de entrada em produção; ' +
    'se a lista tiver duas versões da mesma NT, vale a data da mais nova. ' +
    'Filtra por documento e por tipo.',
  inputSchema: {
    type: 'object',
    properties: {
      document: DOC_PROPERTY,
      category: {
        type: 'string',
        enum: Object.keys(CATEGORY_LABEL),
        description:
          'technical-note (Nota Técnica), technical-report (Informe Técnico), legislation (Ajuste SINIEF e afins) ou news.',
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
    const category = args.category;
    if (category !== undefined && (typeof category !== 'string' || !(category in CATEGORY_LABEL))) {
      throw new ToolInputError(
        `"category" precisa ser um de: ${Object.keys(CATEGORY_LABEL).join(', ')}.`
      );
    }
    const file = await ctx.data.news();
    const items = file.items
      .filter((n) => (!doc || n.documents.includes(doc)) && (!category || n.category === category))
      .slice(0, limit);
    const page = `${ctx.data.siteUrl}noticias/`;
    const lines =
      items.length === 0
        ? ['Nenhuma publicação com esse filtro.']
        : items.map((n) => {
            const date = n.publishedAt ?? n.firstSeenAt.slice(0, 10);
            const label = CATEGORY_LABEL[n.category] ?? n.category;
            const production = n.rollout?.at(-1)?.production;
            return (
              `- ${date} · ${label} · ${n.source}: ${n.title}` +
              `${production ? ` · Produção: ${production}` : ''}${n.link ? ` (${n.link})` : ''}`
            );
          });
    lines.push(`Mais publicações: ${page}`);
    return text(lines.join('\n'), { updatedAt: file.updatedAt, items, page });
  },
};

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
    'quando é a próxima, quais UFs e documentos passam pelo SVRS e o link do calendário para assinar.',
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
      calendar,
    });
  },
};

export const TOOLS: readonly Tool[] = [getStatus, listIncidents, listNews, getMaintenance];
