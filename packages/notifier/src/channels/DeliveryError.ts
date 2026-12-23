/**
 * Falha de entrega com um motivo que pode ir para o log. O erro cru do `fetch`
 * costuma trazer a URL inteira, e a URL de um webhook (ou o token do Telegram,
 * que vai nela) dá acesso de escrita ao canal: por isso ele não é guardado aqui,
 * nem como `cause`.
 */
export class DeliveryError extends Error {
  constructor(
    reason: string,
    /** Código HTTP, quando o canal chegou a responder. */
    public readonly status?: number,
    /** Tentar de novo daria no mesmo: só mudar a configuração resolve. */
    public readonly permanent = false
  ) {
    super(reason);
    this.name = 'DeliveryError';
  }
}

/** O código do erro (`ENOTFOUND`, `ECONNREFUSED`...), que não traz endereço. */
function errorCode(err: unknown): string | null {
  const { code, cause } = (err ?? {}) as { code?: unknown; cause?: { code?: unknown } | null };
  const found = [code, cause?.code].find((c) => typeof c === 'string');
  return typeof found === 'string' && /^[A-Z][A-Z0-9_]{2,40}$/.test(found) ? found : null;
}

/** Troca um erro qualquer por um `DeliveryError`: só o código do original passa. */
export function toDeliveryError(err: unknown, fallback: string): DeliveryError {
  if (err instanceof DeliveryError) return err;
  const code = errorCode(err);
  return new DeliveryError(code ? `${fallback} (${code})` : fallback);
}

/** Avisos que um canal não entregou pelo mesmo motivo. */
export interface DeliveryFailure {
  readonly channel: string;
  /** Motivo sem URL nem token, próprio para o log. */
  readonly reason: string;
  /** Código HTTP, quando o canal chegou a responder. */
  readonly status?: number;
  /** Quantos eventos se perderam. */
  readonly events: number;
}

/** Uma linha de log por canal e motivo: "discord: HTTP 404 (3 avisos)". */
export function describeFailures(result: {
  readonly failures?: readonly DeliveryFailure[];
}): string[] {
  return (result.failures ?? []).map(
    ({ channel, reason, events }) =>
      `${channel}: ${reason} (${events} ${events === 1 ? 'aviso' : 'avisos'})`
  );
}
