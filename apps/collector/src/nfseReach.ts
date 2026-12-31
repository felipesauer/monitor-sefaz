import type { NfseReach } from '@monitor-sefaz/core';
import { measureFromBrazil, type GlobalpingOptions } from './globalping.js';

/** Prazo da confirmação: a rodada só vai para o site ao vivo depois dela. */
const CONFIRM_TIMEOUT_MS = 20_000;

/**
 * A sonda da confirmação (`confirmNfse`, no core), ou `null` com `GLOBALPING=off`.
 * Vai direto ao ping TCP: a dúvida é só se o servidor aceita conexão, e o HTTPS
 * gastaria dois testes nas APIs que pedem certificado (o ADN).
 */
export function nfseReachFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  options: GlobalpingOptions = {}
): NfseReach | null {
  if (env.GLOBALPING === 'off') return null;
  return (hosts) =>
    measureFromBrazil(hosts, {
      token: env.GLOBALPING_TOKEN,
      timeoutMs: CONFIRM_TIMEOUT_MS,
      ...options,
      tcpHosts: new Set(hosts),
    });
}
