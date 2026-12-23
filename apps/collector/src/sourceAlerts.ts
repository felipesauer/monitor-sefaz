import type { NotificationEventDTO, SourceHealthDTO } from '@monitor-sefaz/contracts';
import { KNOWN_UNREACHABLE_SOURCES } from './driftCheck.js';

/** Enquanto a fonte seguir degradada, o aviso se repete neste intervalo. */
export const SOURCE_REMIND_EVERY_MS = 6 * 60 * 60_000;

/** Quando cada fonte degradada foi avisada pela última vez (nome da fonte → ISO 8601). */
export type SourceAlerts = Readonly<Record<string, string>>;

export interface SourceAlertPlan {
  /** Os avisos que cabem nesta rodada: SOURCE_DEGRADED e, na volta, SOURCE_RECOVERED. */
  readonly events: NotificationEventDTO[];
  /** As fontes avisadas que voltaram: saem do estado, e a próxima queda avisa na hora. */
  readonly recovered: string[];
}

/**
 * Os avisos das fontes OFICIAIS degradadas (drift do portal): um quando a fonte fica
 * degradada e um lembrete a cada `SOURCE_REMIND_EVERY_MS`, como o aviso da medida de
 * São Paulo. Fontes com indisponibilidade estrutural conhecida
 * (`KNOWN_UNREACHABLE_SOURCES`: a Receita, bloqueada nos IPs do Actions) são ignoradas:
 * degradam sempre por infra, não por drift, e o ruído mascararia um drift real.
 */
export function planSourceAlerts(
  sources: readonly SourceHealthDTO[] | undefined,
  alertedAt: SourceAlerts,
  occurredAt: string
): SourceAlertPlan {
  const now = Date.parse(occurredAt);
  const watched = (sources ?? []).filter(
    (s) => s.official && !KNOWN_UNREACHABLE_SOURCES.has(s.source)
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
    return Number.isNaN(last) || now - last >= SOURCE_REMIND_EVERY_MS;
  };
  return {
    events: [
      ...watched
        .filter((s) => s.degraded && isDue(s.source))
        .map((s) => event('SOURCE_DEGRADED', s)),
      ...recovered.map((s) => event('SOURCE_RECOVERED', s)),
    ],
    recovered: recovered.map((s) => s.source),
  };
}
