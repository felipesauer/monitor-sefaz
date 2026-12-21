import type { DeadlineDTO } from '@monitor-sefaz/contracts';

/**
 * O que um Ato Conjunto da Receita e do Comitê Gestor do IBS diz do BP-e. O título
 * não cita o documento, e os atos que só mudam uma data nem o nomeiam: dizem
 * "aéreo de passageiros". Por isso a leitura é pelo texto.
 */
export interface ActContent {
  /** O ato trata do BP-e, mesmo que só o liste entre os documentos. */
  readonly aboutBpe: boolean;
  readonly excerpts: string[];
  readonly deadlines: DeadlineDTO[];
  /** A data do ato, do cabeçalho: nem todo título da lista a traz. */
  readonly date: string | null;
}

const NAMES_BPE = /\bBP-e\b|bilhete de passagem/i;
const PASSENGERS = /de passageiros/i;
/**
 * O transporte de passageiros que não é do BP-e: o fretamento e o CT-e OS
 * (modelo 67) também levam passageiros.
 */
const NOT_BPE = /\bCT-e(?:\s|-)?OS\b|modelo 67|fretamento/i;

/**
 * Se um trecho do ato trata do BP-e: nomeia o documento, ou fala do transporte
 * de passageiros sem ser o fretamento ou o CT-e OS. Os atos que só mudam uma
 * data nem nomeiam o BP-e: dizem "aéreo de passageiros".
 */
const isAboutBpe = (part: string): boolean =>
  NAMES_BPE.test(part) || (PASSENGERS.test(part) && !NOT_BPE.test(part));

/** O que vai no lugar dos trechos quando o PDF é uma imagem, como o do Ato Técnico nº 14/2026. */
export const IMAGE_ONLY =
  'O PDF deste ato é uma imagem, e o monitor não lê o texto dele: abra o link para ver o que ele diz.';

const MAX_EXCERPTS = 20;
const MAX_TEXT = 240;

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

/** Dia, mês por extenso e ano em `AAAA-MM-DD`; `null` quando não é um mês. */
function isoDate(day: string, monthName: string, year: string): string | null {
  const month = MONTHS.indexOf(monthName.toLowerCase()) + 1;
  if (month === 0) return null;
  return `${year}-${String(month).padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/**
 * "Ato Conjunto RFB/CGIBS nº 4, de 30 de julho de 2026" → "2026-07-30". O texto
 * do PDF pode vir com espaço antes da vírgula ("Nº 13 , DE 30 DE NOVEMBRO").
 */
export function actDate(text: string): string | null {
  const match =
    /ato (?:t[ée]cnico )?conjunto[^,]{0,60}?\d+\s*,?\s*de (\d{1,2})º? de (\p{L}+) de (20\d{2})/iu.exec(
      text
    );
  return match ? isoDate(match[1]!, match[2]!, match[3]!) : null;
}

/** "a) aéreo de passageiros: 1º de março de 2027" → o que e quando. */
const DEADLINE = /^(?:[a-z]\)|[IVXLC]+ -)?\s*(.{5,200}?):\s*(\d{1,2})º? de (\p{L}+) de (20\d{2})/iu;

export function readActContent(text: string): ActContent {
  // Sem texto não dá para dizer se o ato trata do BP-e: ele fica no feed geral,
  // sem entrar na página nem nos avisos do BP-e por suposição.
  if (!/\p{L}{4}/u.test(text)) {
    return { aboutBpe: false, excerpts: [IMAGE_ONLY], deadlines: [], date: null };
  }
  const parts = text
    .replace(/https?:\/\/\S+/g, ' ')
    // O cabeçalho que o navegador põe em cada página impressa do Diário Oficial.
    .replace(/\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}.{0,300}? - Imprensa Nacional(?: +\d+\/\d+)?/gs, ' ')
    .replace(/\s+/g, ' ')
    .replace(/BP-\s+e\b/g, 'BP-e')
    // Cada artigo, inciso ou alínea é uma unidade.
    .split(
      /;(?: e)?\s|\s(?=Art\. \d+º?\.? \p{Lu})|(?<=\.)\s(?=(?:Art\.|§|Parágrafo|CAPÍTULO))|(?<=[:;.]) (?=(?:[a-z]\)|[IVXLC]+ -) )/u
    )
    .map((part) => part.trim())
    .filter(isAboutBpe);
  const deadlines = parts.flatMap((part) => {
    const match = DEADLINE.exec(part);
    const date = match ? isoDate(match[2]!, match[3]!, match[4]!) : null;
    return match && date ? [{ what: match[1]!.trim(), date }] : [];
  });
  const excerpts = parts
    // A linha que só lista o documento ("VI - BP-e, modelo 63") não diz nada dele.
    .filter((part) => NAMES_BPE.test(part) || DEADLINE.test(part))
    .filter((part) => !/modelo 63[:.;]?$/.test(part))
    .map((part) => (part.length > MAX_TEXT ? `${part.slice(0, MAX_TEXT - 1).trimEnd()}…` : part))
    .slice(0, MAX_EXCERPTS);
  return {
    aboutBpe: parts.length > 0,
    excerpts,
    deadlines,
    date: actDate(text.replace(/\s+/g, ' ')),
  };
}
