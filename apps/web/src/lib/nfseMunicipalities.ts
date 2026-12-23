import { UF_INFO, type UF } from '@monitor-sefaz/catalog';
import type { NfseMunicipalitiesFileDTO, NfseMunicipalityStatus } from '@monitor-sefaz/contracts';
import { dayKey } from './time.js';

/** A página do gov.br com a lista de municípios conveniados. */
export const ADHESION_PAGE = 'https://www.gov.br/nfse/pt-br/municipios/monitoramento-adesoes';
export const NFSE_FAQ = 'https://www.gov.br/nfse/pt-br/perguntas-frequentes';

/** Quantos municípios a busca mostra de uma vez. */
export const MAX_RESULTS = 8;
/** Com uma letra só, quase todo município serve. */
export const MIN_QUERY = 2;
/** A coleta confere a lista toda semana: depois disto, ela não está conseguindo. */
export const LIST_STALE_MS = 21 * 24 * 60 * 60_000;

export interface Municipality {
  readonly name: string;
  readonly uf: string;
  /** "Mato Grosso". */
  readonly ufName: string;
  readonly status: NfseMunicipalityStatus;
  /** Início de vigência do convênio, `AAAA-MM-DD`. */
  readonly since: string | null;
}

interface Entry {
  readonly municipality: Municipality;
  /** O nome para comparar, por palavra. */
  readonly words: string;
  /** O mesmo com o estado no fim: "bom jesus pi" e "bom jesus piaui". */
  readonly withUf: readonly string[];
  readonly loose: string;
}

/** Minúsculas, sem acento e sem pontuação. "Olho-d'Água" e "olho d agua" ficam iguais. */
export function searchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * O mesmo nome com grafias que se confundem: Luís e Luiz, Melo e Mello, Lajedo e Lagedo,
 * "D'Oeste" e "Doeste". Só entra quando a busca comum não acha nada.
 */
const looseText = (text: string): string =>
  searchText(text)
    .replace(/ /g, '')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/j(?=[ei])/g, 'g')
    .replace(/([a-z])\1+/g, '$1');

export type MunicipalityIndex = readonly Entry[];

export function buildMunicipalityIndex(file: NfseMunicipalitiesFileDTO): MunicipalityIndex {
  return Object.entries(file.ufs).flatMap(([uf, rows]) => {
    const ufName = UF_INFO[uf as UF]?.nome ?? uf;
    return rows.map(([name, status, since]) => {
      const words = searchText(name);
      return {
        municipality: { name, uf, ufName, status, since },
        words,
        withUf: [uf, ufName].map((state) => `${words} ${searchText(state)}`),
        loose: looseText(name),
      };
    });
  });
}

/** Quanto menor, mais perto do que a pessoa escreveu; `null` se não serve. */
function rank(entry: Entry, query: string): number | null {
  if (entry.words === query) return 0;
  if (entry.words.startsWith(query)) return 1;
  if (` ${entry.words}`.includes(` ${query}`)) return 2;
  // "bom jesus pi": o estado só conta depois do nome, senão "ma" traria o Maranhão todo.
  if (query.includes(' ') && entry.withUf.some((name) => name.startsWith(query))) return 1;
  return null;
}

/**
 * Os municípios que o texto pode ser, do mais parecido ao menos: o nome igual, o que
 * começa assim e o que tem uma palavra que começa assim.
 */
export function searchMunicipalities(
  index: MunicipalityIndex,
  text: string,
  uf = ''
): Municipality[] {
  const query = searchText(text);
  if (query.length < MIN_QUERY) return [];
  const pool = uf ? index.filter((e) => e.municipality.uf === uf) : index;
  const found = pool.flatMap((entry) => {
    const score = rank(entry, query);
    return score === null ? [] : [{ entry, score }];
  });
  if (!found.length) {
    const loose = looseText(text);
    if (loose.length < 4) return [];
    for (const entry of pool) {
      if (entry.loose.startsWith(loose))
        found.push({ entry, score: entry.loose === loose ? 0 : 1 });
    }
  }
  return found
    .sort(
      (a, b) =>
        a.score - b.score ||
        a.entry.words.localeCompare(b.entry.words) ||
        a.entry.municipality.uf.localeCompare(b.entry.municipality.uf)
    )
    .map((f) => f.entry.municipality);
}

/** "2026-11-24" → "24/11/2026". O dia da lista é uma data, sem hora nem fuso. */
export const formatListDay = (day: string): string => day.split('-').reverse().join('/');

export interface OperationInfo {
  /** Já opera pela NFS-e Nacional hoje. */
  readonly operating: boolean;
  /** A resposta curta. */
  readonly answer: string;
  /** O que falta dizer, quando a resposta curta não basta. */
  readonly detail?: string;
}

/**
 * Se o município já opera. Aderir não basta: o convênio tem de estar ativo na lista e já
 * ter começado a valer. Num convênio não ativo, a data da lista é só a prevista, e nunca
 * vira um "desde".
 */
export function operationInfo(m: Municipality, now: number): OperationInfo {
  const started = m.since !== null && m.since <= dayKey(now);
  if (m.status === 'inactive') {
    return {
      operating: false,
      answer: 'Ainda não',
      detail:
        'O município assinou o convênio, mas a lista oficial o traz como não ativo.' +
        (m.since
          ? ` O início ${started ? 'estava' : 'está'} previsto para ${formatListDay(m.since)}.`
          : ''),
    };
  }
  if (m.since === null) {
    return { operating: true, answer: 'Sim, mas a lista não diz desde quando' };
  }
  return started
    ? { operating: true, answer: `Sim, desde ${formatListDay(m.since)}` }
    : { operating: false, answer: `Ainda não. Começa em ${formatListDay(m.since)}` };
}
