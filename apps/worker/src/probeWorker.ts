import { connect } from 'cloudflare:sockets';
import { measureAll, type ConnectFn, type ProbeReport } from './brazilProbe.js';

/**
 * Worker à parte só para o experimento de latência a partir do Brasil
 * (`[env.probe]` no wrangler.toml, com posicionamento fixo perto de São Paulo).
 * Fica separado para o posicionamento não mudar onde o Worker principal roda.
 *
 * `GET /probe/latency` devolve a medição; repetir dentro de um minuto devolve a
 * mesma, então chamar muito não vira muitas conexões aos servidores da SEFAZ.
 */

const REUSE_MS = 60_000;
let last: ProbeReport | null = null;
let running: Promise<ProbeReport> | null = null;

async function report(): Promise<ProbeReport> {
  if (last && Date.now() - Date.parse(last.measuredAt) < REUSE_MS) return last;
  running ??= measureAll(connect as unknown as ConnectFn)
    .then((r) => (last = r))
    .finally(() => {
      running = null;
    });
  return running;
}

export default {
  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (!pathname.endsWith('/probe/latency')) {
      return new Response('{"error":"rota não encontrada"}', {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(await report()), {
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  },
};
