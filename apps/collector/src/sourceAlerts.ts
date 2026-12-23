import type { NotificationEventDTO, SourceHealthDTO } from '@monitor-sefaz/contracts';

/** Enquanto a fonte seguir degradada, o aviso se repete neste intervalo. */
export const SOURCE_REMIND_EVERY_MS = 6 * 60 * 60_000;

/**
 * Quantas coletas seguidas a fonte passa degradada antes do primeiro aviso: meia hora. A
 * máquina do Actions às vezes fica sem rota até a Receita por até 4 coletas seguidas.
 */
export const SOURCE_CONFIRM_ROUNDS = 6;

/** Quando cada fonte degradada foi avisada pela última vez (nome da fonte → ISO 8601). */
export type SourceAlerts = Readonly<Record<string, string>>;

/** Há quantas coletas seguidas cada fonte está degradada; as que estão bem não aparecem. */
export type SourceDegradedRounds = Readonly<Record<string, number>>;

export interface SourceAlertPlan {
  /** Os avisos que cabem nesta rodada: SOURCE_DEGRADED e, na volta, SOURCE_RECOVERED. */
  readonly events: NotificationEventDTO[];
  /** As fontes avisadas que voltaram: saem do estado, e a próxima queda avisa na hora. */
  readonly recovered: string[];
  /** A contagem com esta rodada, para guardar. */
  readonly rounds: SourceDegradedRounds;
}

/**
 * Os avisos das fontes OFICIAIS degradadas (drift do portal): um quando a fonte passa
 * `SOURCE_CONFIRM_ROUNDS` coletas seguidas degradada e um lembrete a cada
 * `SOURCE_REMIND_EVERY_MS`, como o aviso da medida de São Paulo.
 */
export function planSourceAlerts(
  sources: readonly SourceHealthDTO[] | undefined,
  alertedAt: SourceAlerts,
  previousRounds: SourceDegradedRounds,
  occurredAt: string
): SourceAlertPlan {
  if (!sources) return { events: [], recovered: [], rounds: previousRounds };
  const now = Date.parse(occurredAt);
  const watched = sources.filter((s) => s.official);
  const degraded = watched.filter((s) => s.degraded);
  const rounds: SourceDegradedRounds = Object.fromEntries(
    degraded.map((s) => [s.source, (previousRounds[s.source] ?? 0) + 1])
  );
  const recovered = watched.filter((s) => !s.degraded && alertedAt[s.source]);
  const event = (type: 'SOURCE_DEGRADED' | 'SOURCE_RECOVERED', s: SourceHealthDTO) => ({
    type,
    source: s.source,
    occurredAt,
    payload: { coverage: s.coverage, collected: s.collected, expected: s.expected },
  });
  const isDue = (source: string): boolean => {
    const last = Date.parse(alertedAt[source] ?? '');
    if (Number.isNaN(last)) return (rounds[source] ?? 0) >= SOURCE_CONFIRM_ROUNDS;
    return now - last >= SOURCE_REMIND_EVERY_MS;
  };
  return {
    events: [
      ...degraded.filter((s) => isDue(s.source)).map((s) => event('SOURCE_DEGRADED', s)),
      ...recovered.map((s) => event('SOURCE_RECOVERED', s)),
    ],
    recovered: recovered.map((s) => s.source),
    rounds,
  };
}
