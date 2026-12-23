import type { NewsItemDTO } from '@monitor-sefaz/contracts';

/**
 * A mesma notícia publicada por mais de um órgão, com títulos um pouco diferentes
 * ("termina em 20 de dezembro" e "termina no domingo (20/12)").
 *
 * Só vale entre as fontes desta lista, da mais específica para a mais geral, e a
 * mais específica fica: o Comitê Gestor só trata do IBS, a Receita, de tributo
 * federal, e a Fazenda, de tudo (e republica as outras duas). As Notas Técnicas e os
 * atos nunca passam por aqui: neles, títulos quase iguais são publicações diferentes.
 */
const SOURCES: readonly string[] = [
  'Comitê Gestor do IBS',
  'Receita Federal',
  'Ministério da Fazenda',
];

/** Fração das palavras em comum a partir da qual dois títulos são a mesma notícia. */
const MIN_SIMILARITY = 0.7;

const DAY_MS = 86_400_000;

/** Siglas que um órgão abrevia e o outro escreve por extenso. */
const ACRONYMS: readonly [RegExp, string][] = [
  [/\brfb\b/g, 'receita federal'],
  [/\bpgdas(?:-?d)?\b/g, 'programa gerador documento arrecadacao simples nacional'],
  [/\bcomite gestor do (?:ibs|imposto sobre bens e servicos)\b/g, 'cgibs'],
];

const STOP_WORDS = new Set(
  'a o as os e de da do das dos em na no nas nos ao aos com para por pela pelo pelas pelos que um uma sobre'.split(
    ' '
  )
);

/** As palavras que contam num título: sem acento, sem palavra vazia e sem o "s" do plural. */
function titleWords(title: string): Set<string> {
  let text = title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  for (const [pattern, full] of ACRONYMS) text = text.replace(pattern, full);
  const words = text.replace(/\bdf-e\b/g, 'dfe').match(/[a-z0-9]+/g) ?? [];
  return new Set(
    words
      .filter((word) => !STOP_WORDS.has(word))
      .map((word) => (word.length > 3 ? word.replace(/s$/, '') : word))
  );
}

/**
 * Se cada título tem um número que o outro não tem ("Ato 12" e "Ato 13"): são
 * publicações diferentes, por mais parecido que seja o resto.
 */
function numbersConflict(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  const onlyIn = (x: ReadonlySet<string>, y: ReadonlySet<string>) =>
    [...x].some((word) => /^\d+$/.test(word) && !y.has(word));
  return onlyIn(a, b) && onlyIn(b, a);
}

export function isSameTitle(titleA: string, titleB: string): boolean {
  const a = titleWords(titleA);
  const b = titleWords(titleB);
  if (numbersConflict(a, b) || a.has('nao') !== b.has('nao')) return false;
  const common = [...a].filter((word) => b.has(word)).length;
  const all = a.size + b.size - common;
  return all > 0 && common / all >= MIN_SIMILARITY;
}

/** No mesmo dia ou em dias vizinhos; sem data de publicação, não dá para dizer. */
function isCloseInTime(a: NewsItemDTO, b: NewsItemDTO): boolean {
  const day = (item: NewsItemDTO) => Date.parse((item.publishedAt ?? '').slice(0, 10));
  return Math.abs(day(a) - day(b)) <= DAY_MS;
}

/**
 * Junta as notícias repetidas entre os órgãos e devolve a lista na mesma ordem. A que
 * fica herda a data mais antiga em que o feed viu qualquer uma delas, os documentos e
 * a marca de reforma tributária. Função pura.
 */
export function mergeSameNews(items: readonly NewsItemDTO[]): NewsItemDTO[] {
  const rank = (item: NewsItemDTO) =>
    item.category === 'news' ? SOURCES.indexOf(item.source) : -1;
  const merged = new Map<string, NewsItemDTO>();
  const dropped = new Set<string>();
  const byRank = items.filter((item) => rank(item) >= 0).sort((a, b) => rank(a) - rank(b));
  for (const item of byRank) {
    const kept = [...merged.values()].find(
      (other) =>
        other.source !== item.source &&
        isCloseInTime(other, item) &&
        isSameTitle(other.title, item.title)
    );
    if (!kept) {
      merged.set(item.id, item);
      continue;
    }
    dropped.add(item.id);
    merged.set(kept.id, {
      ...kept,
      documents: [...new Set([...kept.documents, ...item.documents])],
      firstSeenAt: kept.firstSeenAt < item.firstSeenAt ? kept.firstSeenAt : item.firstSeenAt,
      ...(kept.taxReform || item.taxReform ? { taxReform: true } : {}),
    });
  }
  return items.flatMap((item) => (dropped.has(item.id) ? [] : [merged.get(item.id) ?? item]));
}
