import {
  countsAsIncident,
  type NotificationEventDTO,
  type ServiceStateValue,
  type ServiceStatusDTO,
  type SummaryDTO,
} from '@monitor-sefaz/contracts';

/** O que o resumo precisa de cada serviço para dizer quais estão com problema. */
export type DigestService = Pick<ServiceStatusDTO, 'document' | 'uf' | 'authorizer' | 'state'>;

/** Um documento com problema num autorizador, e em quais UFs. */
export interface DigestProblem {
  readonly document: string;
  readonly authorizer: string;
  readonly state: ServiceStateValue;
  readonly ufs: readonly string[];
}

/** Junta os serviços fora do ar e instáveis: a queda antes, e a que pega mais UFs primeiro. */
function digestProblems(services: readonly DigestService[]): DigestProblem[] {
  const groups = new Map<string, DigestProblem & { ufs: string[] }>();
  for (const { document, uf, authorizer, state } of services) {
    if (!countsAsIncident(state)) continue;
    const key = [document, authorizer, state].join('|');
    const group = groups.get(key) ?? { document, authorizer, state, ufs: [] };
    group.ufs.push(uf);
    groups.set(key, group);
  }
  const slow = ({ state }: DigestProblem) => Number(state === 'SLOWDOWN');
  return [...groups.values()].sort((a, b) => slow(a) - slow(b) || b.ufs.length - a.ufs.length);
}

/** Data UTC no formato YYYY-MM-DD (dia do último digest enviado). */
export function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Decide se esta rodada deve emitir o resumo diário e monta o evento DAILY_DIGEST.
 * Função PURA (recebe a hora atual e a data do último digest).
 *
 * Gatilho IDEMPOTENTE por dia, robusto a rodadas que falham ou atrasam (na coleta do
 * Actions e na do self-host, nenhuma rodada é garantida):
 * emite quando a hora UTC atual é >= `targetHour` E ainda não houve digest hoje
 * (`lastDigestDate !== hoje`). Assim:
 * - se o cron PULAR a hora-alvo exata, o digest ainda sai na próxima rodada do dia;
 * - se o cron rodar VÁRIAS vezes após a hora-alvo, só o primeiro do dia dispara.
 * `targetHour` vem de NOTIFY_DIGEST_HOUR (0–23); ausente/inválido = desligado.
 * `services` são os da mesma leitura do resumo: os com problema vão no payload.
 */
export function buildDigestEvent(
  summary: SummaryDTO,
  targetHour: number | null,
  now: Date,
  lastDigestDate: string | null,
  services: readonly DigestService[] = []
): NotificationEventDTO | null {
  if (targetHour === null) return null;
  const today = utcDate(now);
  if (now.getUTCHours() < targetHour || lastDigestDate === today) {
    return null;
  }
  return {
    type: 'DAILY_DIGEST',
    occurredAt: now.toISOString(),
    payload: {
      total: summary.total,
      operational: summary.operational,
      failing: summary.failing,
      unread: summary.unread ?? 0,
      availability: summary.availability,
      avgLatencyMs: summary.avgLatencyMs,
      problems: digestProblems(services),
      degradedSources: (summary.sources ?? []).filter((s) => s.degraded).map((s) => s.source),
    },
  };
}

/** Interpreta NOTIFY_DIGEST_HOUR: inteiro 0–23 válido, senão null (desligado). */
export function parseDigestHour(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 && n <= 23 ? n : null;
}
