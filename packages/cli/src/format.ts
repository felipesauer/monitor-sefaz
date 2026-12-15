import { STATE_LABEL, UFS, docLabel, servicesOf } from './status.js';
import type { State, StatusSnapshot } from './status.js';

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
}

function paint(text: string, state: State, opts: FormatOptions): string {
  return opts.color ? `${COLOR[state]}${text}${RESET}` : text;
}

/** "atualizado às 12:00 (Brasília)", ou vazio se a data não for válida. */
export function updatedAt(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const hhmm = at.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  });
  return `atualizado às ${hhmm} (Brasília)`;
}

/** Quadro de uma UF: uma linha por documento. */
export function formatUf(snapshot: StatusSnapshot, uf: string, opts: FormatOptions): string {
  const services = servicesOf(snapshot, uf);
  const stamp = updatedAt(snapshot.generatedAt);
  const lines = [`SEFAZ-${uf}${stamp ? ` · ${stamp}` : ''}`];
  if (services.length === 0) {
    lines.push('  Sem leitura para esta UF.');
    return lines.join('\n');
  }
  const width = Math.max(...services.map((s) => docLabel(s.document).length));
  for (const s of services) {
    const detail = s.state === 'OPERATIONAL' || s.cStat === null ? '' : `  cStat ${s.cStat}`;
    const label = STATE_LABEL[s.state];
    lines.push(
      `  ${paint('●', s.state, opts)} ${docLabel(s.document).padEnd(width)}  ${paint(label, s.state, opts)}${detail}`
    );
  }
  return lines.join('\n');
}

/** Visão geral: só as UFs com algum serviço fora do normal. */
export function formatOverview(snapshot: StatusSnapshot, opts: FormatOptions): string {
  const stamp = updatedAt(snapshot.generatedAt);
  const lines = [`SEFAZ, todas as UFs${stamp ? ` · ${stamp}` : ''}`];
  const problems = UFS.flatMap((uf) => {
    const bad = servicesOf(snapshot, uf).filter((s) => s.state !== 'OPERATIONAL');
    return bad.length ? [{ uf, bad }] : [];
  });
  if (problems.length === 0) {
    lines.push(
      `  ${paint('●', 'OPERATIONAL', opts)} Todas as ${UFS.length} UFs operando normalmente.`
    );
    return lines.join('\n');
  }
  for (const { uf, bad } of problems) {
    const parts = bad.map(
      (s) => `${docLabel(s.document)} ${paint(STATE_LABEL[s.state].toLowerCase(), s.state, opts)}`
    );
    lines.push(`  ${uf}  ${parts.join(', ')}`);
  }
  const ok = UFS.length - problems.length;
  lines.push(`  ${ok} ${ok === 1 ? 'outra UF opera' : 'outras UFs operam'} normalmente.`);
  return lines.join('\n');
}
