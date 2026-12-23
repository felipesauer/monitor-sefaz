import type { SourceHealth } from '@monitor-sefaz/core';

/** Resultado da avaliação de drift a partir da saúde por fonte. */
export interface DriftReport {
  /** Há drift? (ao menos uma fonte OFICIAL degradada.) */
  readonly drift: boolean;
  /** Nomes das fontes oficiais degradadas. */
  readonly degradedOfficial: string[];
  /** Linhas legíveis por fonte, para o log do CI. */
  readonly lines: string[];
  /** O que aconteceu com cada fonte oficial degradada, para quem vai investigar. */
  readonly problems: string[];
}

function problem({ source, collected, expected, error }: SourceHealth): string {
  return collected === 0
    ? `${source}: nenhum serviço lido (${error ?? 'sem conexão, ou a página mudou por inteiro'}).`
    : `${source}: só ${collected} de ${expected} serviços lidos. Uma das páginas falhou ou mudou de formato.`;
}

/**
 * Avalia o diagnóstico por fonte de uma coleta AO VIVO e decide se há drift.
 * Função PURA. Drift = alguma fonte OFICIAL veio degradada (cobertura abaixo do
 * piso): o sinal de que o portal mudou o HTML e o parser parou de casar. Fontes
 * não-oficiais não contam (o consenso não depende delas para o estado). Uma máquina
 * do Actions sem rota até a fonte dá o mesmo sinal: por isso o `drift-check.yml` só
 * acusa depois de confirmar em outra máquina.
 */
export function evaluateDrift(sources: readonly SourceHealth[]): DriftReport {
  const degraded = sources.filter((s) => s.official && s.degraded);
  return {
    drift: degraded.length > 0,
    degradedOfficial: degraded.map((s) => s.source),
    lines: sources.map(
      (s) =>
        `  ${s.official ? '[oficial]' : '[terceiro]'} ${s.source}: ` +
        `${s.collected}/${s.expected} (${Math.round(s.coverage * 100)}%)` +
        `${s.degraded ? ' (DEGRADADA)' : ''}`
    ),
    problems: degraded.map(problem),
  };
}
