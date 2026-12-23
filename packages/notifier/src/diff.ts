import {
  countsAsIncident,
  isUp,
  type NotificationEventDTO,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';

/** Um serviço com o mínimo que a detecção de transição precisa. */
type ServiceLike = Pick<ServiceStatusDTO, 'id' | 'uf' | 'document' | 'state' | 'cStat' | 'source'> &
  Partial<Pick<ServiceStatusDTO, 'authorizer'>>;

const CONTINGENCY = 'CONTINGENCY';
/** Falha da leitura: não diz nada sobre a SEFAZ, então não é queda nem volta. */
const UNREAD = 'ERROR';

/**
 * Detecta as transições de estado entre dois snapshots e as traduz em eventos de
 * notificação. Função PURA: é a fonte única de verdade da semântica de eventos,
 * reusada tanto no Scheduler da API (que guarda `prev` num Map em memória) quanto
 * no collector (que reconstrói `prev` do history.json). Não faz I/O.
 *
 * Regras (espelham a semântica de mudança de estado do Scheduler):
 * - BASELINE: um serviço presente em `next` mas AUSENTE em `prev` não gera evento
 *   (não sabemos o estado anterior; a primeira coleta nunca "alarma").
 * - Disponibilidade (a mesma regra do arquivo de ocorrências, `countsAsIncident`:
 *   problema é DOWN ou SLOWDOWN; CONTINGENCY conta como "no ar"):
 *     no ar ou sem leitura → DOWN ou SLOWDOWN  ⇒ SERVICE_DOWN
 *     SLOWDOWN → DOWN                          ⇒ SERVICE_DOWN (de lento para fora do ar)
 *     DOWN ou SLOWDOWN → no ar                 ⇒ SERVICE_RECOVERED
 *   `currentState` diz se o SERVICE_DOWN é queda ou lentidão. DOWN → SLOWDOWN não
 *   gera nada: o problema continua, e a volta ainda vai ser avisada.
 * - Contingência (independente de DOWN/RECOVERED):
 *     ≠CONTINGENCY → CONTINGENCY           ⇒ CONTINGENCY_ENTERED
 *     CONTINGENCY → outro estado LIDO      ⇒ CONTINGENCY_EXITED
 * - Sem leitura (ERROR) nunca vira queda, volta nem saída de contingência.
 *
 * Quem chama deve passar em `prev` o último estado LIDO de cada serviço. Com um
 * ERROR em `prev`, o que havia antes dele se perdeu: um problema em `next` é
 * avisado (melhor repetir um aviso do que perder uma queda), e uma volta não.
 *
 * Um mesmo serviço pode emitir DOIS eventos numa transição (ex.: DOWN→CONTINGENCY
 * gera SERVICE_RECOVERED **e** CONTINGENCY_ENTERED): são sinais ortogonais.
 */
export function detectTransitions(
  prev: readonly ServiceLike[],
  next: readonly ServiceLike[],
  occurredAt: string
): NotificationEventDTO[] {
  const prevById = new Map(prev.map((s) => [s.id, s]));
  const events: NotificationEventDTO[] = [];

  // NOTA DE DESIGN, serviço que SOME de `next` (estava em `prev`, sumiu agora):
  // deliberadamente NÃO gera evento. Tratá-lo como SERVICE_DOWN seria falso-alarme
  // em coleta parcial (uma fonte deixou de cobrir aquela UF). E o caso real de
  // "todas as fontes pararam de cobrir" já é sinalizado pelo SOURCE_DEGRADED do
  // consenso (Fase 8). Iterar só `next` é, portanto, correto, não uma lacuna.
  for (const cur of next) {
    const before = prevById.get(cur.id);
    if (!before) {
      continue; // baseline: sem estado anterior, sem evento
    }
    if (before.state === cur.state) {
      continue; // sem mudança
    }

    const base = {
      serviceId: cur.id,
      uf: cur.uf,
      document: cur.document,
      previousState: before.state,
      currentState: cur.state,
      cStat: cur.cStat,
      source: cur.source,
      occurredAt,
      // Quem lê o aviso quer saber de quem é a queda: os canais juntam por ele.
      ...(cur.authorizer ? { payload: { authorizer: cur.authorizer } } : {}),
    };

    // Disponibilidade
    const hadProblem = countsAsIncident(before.state);
    const hasProblem = countsAsIncident(cur.state);
    if (hasProblem && (!hadProblem || cur.state === 'DOWN')) {
      events.push({ ...base, type: 'SERVICE_DOWN' });
    } else if (hadProblem && isUp(cur.state)) {
      events.push({ ...base, type: 'SERVICE_RECOVERED' });
    }

    // Contingência (ortogonal à disponibilidade)
    if (before.state !== CONTINGENCY && cur.state === CONTINGENCY) {
      events.push({ ...base, type: 'CONTINGENCY_ENTERED' });
    } else if (before.state === CONTINGENCY && cur.state !== UNREAD) {
      events.push({ ...base, type: 'CONTINGENCY_EXITED' });
    }
  }

  return events;
}
