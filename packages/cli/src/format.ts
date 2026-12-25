import { UFS, docLabel, filterList, isStale, servicesOf, stateText, unreadIn } from './status.js';
import type { Filter, State, StatusSnapshot, UnreadGap } from './status.js';

const COLOR: Record<State, string> = {
  OPERATIONAL: '\x1b[32m',
  CONTINGENCY: '\x1b[34m',
  SLOWDOWN: '\x1b[33m',
  DOWN: '\x1b[31m',
  ERROR: '\x1b[90m',
};
const RESET = '\x1b[0m';

export interface FormatOptions {
  /** Pinta os estados com cores ANSI (só quando a saída é um terminal). */
  color: boolean;
  /** Só este documento (`NFe`, `CTe`...), ou só estes. */
  doc?: Filter;
  /** Relógio: com ele, uma leitura velha sai com um aviso. */
  now?: number;
}

export function paint(text: string, state: State, opts: FormatOptions): string {
  return opts.color ? `${COLOR[state]}${text}${RESET}` : text;
}

/** "atualizado em 15/12/2026 às 12:00 (Brasília)", ou vazio se a data não for válida. */
export function updatedAt(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const timeZone = 'America/Sao_Paulo';
  const day = at.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone,
  });
  const hhmm = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone });
  return `atualizado em ${day} às ${hhmm} (Brasília)`;
}

/** "35 min", "2 h", "3 dias". */
function ageText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h`;
  return `${Math.floor(hours / 24)} dias`;
}

/** O aviso de leitura velha, ou `null` quando ela é recente. */
export function staleNote(generatedAt: string, now: number): string | null {
  if (!isStale(generatedAt, now)) return null;
  const at = Date.parse(generatedAt);
  return Number.isNaN(at)
    ? 'Atenção: esta leitura veio sem data; não dá para saber se é recente.'
    : `Atenção: esta leitura é de ${ageText(now - at)} atrás; a coleta pode estar parada.`;
}

/** "NF-e em SP; BP-e em MG, MT", com as UFs sem nenhum documento juntas numa parte só. */
function unreadText(gaps: readonly UnreadGap[], emptyUfs: readonly string[]): string {
  const where = (ufs: readonly string[]) =>
    ufs.length === UFS.length ? `nas ${UFS.length} UFs` : `em ${ufs.join(', ')}`;
  const parts = gaps.flatMap((gap) => {
    const ufs = gap.ufs.filter((uf) => !emptyUfs.includes(uf));
    return ufs.length ? [`${docLabel(gap.document)} ${where(ufs)}`] : [];
  });
  return [...(emptyUfs.length ? [`nenhum documento ${where(emptyUfs)}`] : []), ...parts].join('; ');
}

/** O título do quadro com a data da leitura, e o aviso quando ela é velha. */
export function header(title: string, readAt: string, opts: FormatOptions): string[] {
  const stamp = updatedAt(readAt);
  const note = opts.now === undefined ? null : staleNote(readAt, opts.now);
  return [`${title}${stamp ? ` · ${stamp}` : ''}`, ...(note ? [`  ${note}`] : [])];
}

function filterDoc(snapshot: StatusSnapshot, doc?: Filter): StatusSnapshot {
  const docs = filterList(doc);
  if (!docs.length) return snapshot;
  return { ...snapshot, services: snapshot.services.filter((s) => docs.includes(s.document)) };
}

/** Quadro de uma UF: uma linha por documento. */
export function formatUf(snapshot: StatusSnapshot, uf: string, opts: FormatOptions): string {
  const services = servicesOf(filterDoc(snapshot, opts.doc), uf);
  const lines = header(`SEFAZ-${uf}`, snapshot.generatedAt, opts);
  if (services.length === 0) {
    const docs = filterList(opts.doc).map(docLabel).join(', ');
    lines.push(docs ? `  Sem leitura de ${docs} nesta UF.` : '  Sem leitura para esta UF.');
    return lines.join('\n');
  }
  const width = Math.max(...services.map((s) => docLabel(s.document).length));
  for (const s of services) {
    const detail = s.state === 'OPERATIONAL' || s.cStat === null ? '' : `  cStat ${s.cStat}`;
    const label = stateText(s);
    lines.push(
      `  ${paint('●', s.state, opts)} ${docLabel(s.document).padEnd(width)}  ${paint(label, s.state, opts)}${detail}`
    );
  }
  const gaps = unreadIn(services, uf, opts.doc);
  if (gaps.length > 0) {
    lines.push(`  Sem leitura: ${gaps.map((g) => docLabel(g.document)).join(', ')}.`);
  }
  return lines.join('\n');
}

/** Um quadro por UF pedida, ou a visão geral sem nenhuma. O aviso de leitura velha sai uma vez só. */
export function formatStatus(
  snapshot: StatusSnapshot,
  uf: Filter | undefined,
  opts: FormatOptions
): string {
  const ufs = filterList(uf);
  if (!ufs.length) return formatOverview(snapshot, opts);
  return ufs
    .map((u, i) => formatUf(snapshot, u, i === 0 ? opts : { ...opts, now: undefined }))
    .join('\n\n');
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** Visão geral: só as UFs com algum serviço fora do normal, e o que não teve leitura. */
export function formatOverview(snapshot: StatusSnapshot, opts: FormatOptions): string {
  const view = filterDoc(snapshot, opts.doc);
  const lines = header('SEFAZ, todas as UFs', snapshot.generatedAt, opts);
  const byUf = UFS.map((uf) => ({ uf, services: servicesOf(view, uf) }));
  const read = byUf.filter(({ services }) => services.length > 0);
  const problems = read.flatMap(({ uf, services }) => {
    const bad = services.filter((s) => s.state !== 'OPERATIONAL');
    return bad.length ? [{ uf, bad }] : [];
  });
  const gaps = unreadIn(view.services, undefined, opts.doc);
  const ok = read.length - problems.length;
  for (const { uf, bad } of problems) {
    const parts = bad.map(
      (s) => `${docLabel(s.document)} ${paint(lowerFirst(stateText(s)), s.state, opts)}`
    );
    lines.push(`  ${uf}  ${parts.join(', ')}`);
  }
  if (read.length === 0) {
    lines.push('  Nenhum serviço lido: não dá para dizer se a SEFAZ está no ar.');
  } else if (problems.length > 0) {
    lines.push(`  ${ok} ${ok === 1 ? 'outra UF opera' : 'outras UFs operam'} normalmente.`);
  } else {
    const all =
      gaps.length === 0
        ? `Todas as ${UFS.length} UFs operando normalmente.`
        : `Tudo o que foi lido opera normalmente, em ${ok} ${ok === 1 ? 'UF' : 'UFs'}.`;
    lines.push(`  ${paint('●', 'OPERATIONAL', opts)} ${all}`);
  }
  if (gaps.length > 0) {
    // Com documentos escolhidos, a UF sem eles não está "sem nenhum documento".
    const emptyUfs = filterList(opts.doc).length
      ? []
      : UFS.filter((uf) => !read.some((r) => r.uf === uf));
    lines.push(`  Sem leitura: ${unreadText(gaps, emptyUfs)}.`);
  }
  return lines.join('\n');
}
