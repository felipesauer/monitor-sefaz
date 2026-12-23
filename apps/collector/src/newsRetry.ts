import { shouldRefreshNews } from './news.js';

/**
 * As fontes que falharam na última atualização do feed, para a rodada seguinte
 * tentar só elas. A falha é da rodada, e não da fonte: os hosts federais recusam
 * algumas máquinas do Actions, e aí caem juntos, enquanto a rodada seguinte, em outra
 * máquina, costuma ler tudo (medição na issue #288). Repetir na mesma rodada não
 * adiantaria, e esperar a próxima hora deixava o feed atrasado sem motivo.
 */
export interface NewsRetryState {
  /** Nomes das fontes (`NewsSource.name`) ainda sem leitura. */
  readonly failed: readonly string[];
  /** Quantas vezes elas já foram tentadas de novo desde a última atualização completa. */
  readonly retries: number;
}

export const NO_RETRY: NewsRetryState = { failed: [], retries: 0 };

/** Com o portal mesmo fora do ar, para de insistir até a próxima atualização completa. */
export const MAX_NEWS_RETRIES = 3;

/** O que buscar nesta rodada: todas as fontes, só as que falharam, ou nada. */
export type NewsFetchPlan = 'all' | 'none' | { readonly only: readonly string[] };

export function planNewsFetch(
  updatedAt: string,
  now: number,
  refreshMs: number,
  state: NewsRetryState
): NewsFetchPlan {
  if (shouldRefreshNews(updatedAt, now, refreshMs)) return 'all';
  if (state.failed.length === 0 || state.retries >= MAX_NEWS_RETRIES) return 'none';
  return { only: state.failed };
}

/** O estado depois da busca, com as fontes que falharam nela. */
export function nextRetryState(
  plan: NewsFetchPlan,
  state: NewsRetryState,
  failed: readonly string[]
): NewsRetryState {
  if (plan === 'none') return state;
  if (failed.length === 0) return NO_RETRY;
  return { failed, retries: plan === 'all' ? 0 : state.retries + 1 };
}

/** Lê o estado gravado; fora do formato, conta como nada pendente. */
export function parseRetryState(raw: string): NewsRetryState {
  try {
    const value = JSON.parse(raw) as Partial<NewsRetryState> | null;
    if (
      !Array.isArray(value?.failed) ||
      !value.failed.every((name) => typeof name === 'string') ||
      !Number.isInteger(value.retries)
    ) {
      return NO_RETRY;
    }
    return { failed: value.failed, retries: value.retries! };
  } catch {
    return NO_RETRY;
  }
}
