import type { ServiceStateValue } from './schemas.js';

/**
 * Fonte ÚNICA da definição de "no ar". Um serviço está disponível quando opera
 * normalmente OU via contingência (SVC): em ambos a SEFAZ responde (cStat 107).
 *
 * Aceita string genérica porque o enum `ServiceState` do core tem os MESMOS
 * valores textuais (`Operational = 'OPERATIONAL'`, etc.), então collector,
 * worker, API, core e front compartilham este predicado sem conversão.
 *
 * Antes existiam 4 cópias literais e 3 divergências (algumas contavam só
 * OPERATIONAL), fazendo a MESMA frota render availability/uptime diferentes
 * conforme o app. Manter um só lugar elimina essa divergência.
 */
export function isUp(state: ServiceStateValue | string): boolean {
  return state === 'OPERATIONAL' || state === 'CONTINGENCY';
}

/**
 * Latência média (ms) das medições, arredondada; `null` se não houver nenhuma.
 *
 * `latencyMs === 0` é "não medido", e não entra na conta: é o que mandam as fontes que
 * não medem o tempo (as do BP-e e da NF3e, por exemplo), e nenhuma leitura pela rede
 * leva 0 ms. Contado, ele puxaria a média para baixo.
 */
export function averageLatency(latenciesMs: readonly number[]): number | null {
  const valid = latenciesMs.filter((ms) => ms > 0);
  if (valid.length === 0) return null;
  return Math.round(valid.reduce((a, b) => a + b, 0) / valid.length);
}
