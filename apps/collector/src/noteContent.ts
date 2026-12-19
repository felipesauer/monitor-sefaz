import type { NoteContentDTO, NoteImpact } from '@monitor-sefaz/contracts';
import { readHistoryTable, SAME_ROW, type Cell } from './noteTable.js';

/** Quantas mudanças e rejeições guardar por NT, para o `news.json` não inchar. */
const MAX_CHANGES = 12;
const MAX_RULES = 40;
const MAX_TEXT = 200;

/** Distância (pt) entre duas linhas do mesmo texto. */
const LINE_GAP = 14;

const clip = (text: string): string => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1).trimEnd()}…` : clean;
};

/** O marcador de lista, que nas fontes de símbolo vem como caractere privado. */
const BULLET = /^[•·▪\-–\uE000-\uF8FF]$/;

/**
 * As mudanças da tabela "Histórico de atualizações", na ordem da NT. Cada uma
 * começa num marcador ou, na tabela sem marcadores, na linha de uma versão; as
 * linhas seguintes são a continuação dela.
 */
export function parseChanges(pages: readonly (readonly Cell[])[]): string[] {
  const table = readHistoryTable(pages);
  if (!table) return [];
  const { below, versions, left } = table;
  const last = versions.at(-1)!;
  const first = versions[0]!;
  const column = below
    .filter((c) => c.x > first.x + first.width && c.x < left)
    .sort((a, b) => b.y - a.y || a.x - b.x);
  const bullets = column.filter((c) => BULLET.test(c.str));
  const starts = bullets.length > 0 ? bullets : versions;

  const changes: string[][] = [];
  let previous = Number.POSITIVE_INFINITY;
  let startedAt: Cell | null = null;
  for (const cell of column) {
    if (BULLET.test(cell.str)) continue;
    // Abaixo da última versão, um espaço maior é o fim da tabela.
    if (cell.y < last.y - SAME_ROW && previous - cell.y > LINE_GAP) break;
    const start = starts.find((s) => Math.abs(s.y - cell.y) <= SAME_ROW);
    if (start && start !== startedAt) {
      changes.push([]);
      startedAt = start;
    }
    changes.at(-1)?.push(cell.str);
    previous = cell.y;
  }
  return changes
    .map((lines) => clip(lines.join(' ')))
    .filter((text) => text !== '')
    .slice(-MAX_CHANGES);
}

/** As rejeições das tabelas de regras: o código da coluna cStat e a mensagem dela. */
export function parseRules(pages: readonly (readonly Cell[])[]): NoteContentDTO['rules'] {
  const rules = new Map<string, string>();
  for (const page of pages) {
    for (const cell of page) {
      if (!/^Rejei[çc][ãa]o:/i.test(cell.str.trim())) continue;
      // A tabela também numera as linhas ("001"): o cStat é o número mais à direita.
      const code = page
        .filter((c) => c.x < cell.x && Math.abs(c.y - cell.y) <= 2)
        .filter((c) => /^\d{3,4}$/.test(c.str.trim()))
        .sort((a, b) => b.x - a.x)[0];
      if (!code || rules.has(code.str.trim())) continue;
      const lines = [cell.str];
      let y = cell.y;
      const next = page
        .filter((c) => Math.abs(c.x - cell.x) <= 2 && c.y < cell.y && c.str.trim() !== '')
        .sort((a, b) => b.y - a.y);
      for (const line of next) {
        // O "[chBPe: 999…]" do fim é o modelo da mensagem, não o motivo.
        if (y - line.y > LINE_GAP || /^(?:Rejei|\[|Mensagem)/i.test(line.str.trim())) break;
        lines.push(line.str);
        y = line.y;
      }
      rules.set(
        code.str.trim(),
        clip(lines.join(' ').replace(/^\s*Rejei[çc][ãa]o:\s*|\s*\[[^\]]*\]?\s*$/gi, ''))
      );
    }
  }
  return [...rules].slice(0, MAX_RULES).map(([cStat, message]) => ({ cStat, message }));
}

/** Os eventos que a NT nomeia com o código: "Evento de X (tpEvento = 110130)". */
export function parseEvents(text: string): NoteContentDTO['events'] {
  const events = new Map<string, string>();
  const pattern = /Evento de ([^().;:]{4,90}?)["”]?\s*\(\s*tpEvent\w*\s*=\s*(\d{6})/gi;
  for (const match of text.replace(/\s+/g, ' ').matchAll(pattern)) {
    if (!events.has(match[2]!)) events.set(match[2]!, match[1]!.trim());
  }
  return [...events].map(([code, name]) => ({ code, name }));
}

/**
 * O que a NT muda, com as palavras dela, e em que isso mexe. O `impact` só
 * classifica o que está escrito: não diz se a mudança quebra um sistema, e sim
 * onde olhar.
 */
export function readNoteContent(
  pages: readonly (readonly Cell[])[],
  taxReform: boolean
): NoteContentDTO {
  const changes = parseChanges(pages);
  const rules = parseRules(pages);
  const events = parseEvents(
    pages
      .flat()
      .map((c) => c.str)
      .join(' ')
  );
  const written = changes.join(' ');
  const signals: [NoteImpact, boolean][] = [
    ['event', events.length > 0 || /\beventos?\b/i.test(written)],
    ['layout', /\b(?:campos?|grupos?|leiautes?|schemas?|tags?)\b/i.test(written)],
    ['validation', rules.length > 0],
    ['tax', taxReform || /\b(?:al[íi]quotas?|impostos?|tribut\w+)\b/i.test(written)],
  ];
  return { impact: signals.filter(([, on]) => on).map(([name]) => name), changes, events, rules };
}
