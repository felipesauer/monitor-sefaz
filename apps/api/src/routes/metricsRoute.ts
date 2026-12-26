import type { FastifyInstance } from 'fastify';
import {
  isUp,
  serviceStateSchema,
  statusQuerySchema,
  type ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import type { StatusStore } from '../store/StatusStore.js';
import { lastRound } from './lastRound.js';
import { queryOf } from './query.js';

type Labels = Readonly<Record<string, string>>;
type Sample = readonly [labels: Labels, value: number];

/** No texto do Prometheus, a barra, as aspas e a quebra de linha de um rótulo têm escape. */
function escapeLabel(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function gauge(name: string, help: string, samples: readonly Sample[]): string {
  const lines = samples.map(([labels, value]) => {
    const pairs = Object.entries(labels).map(([key, text]) => `${key}="${escapeLabel(text)}"`);
    return `${name}${pairs.length ? `{${pairs.join(',')}}` : ''} ${value}`;
  });
  return [`# HELP ${name} ${help}`, `# TYPE ${name} gauge`, ...lines].join('\n');
}

const labelsOf = ({ document, uf, authorizer }: ServiceStatusDTO): Labels => ({
  document,
  uf,
  authorizer,
});

/** O snapshot e a hora da rodada no formato de texto do Prometheus. */
export function renderMetrics(services: readonly ServiceStatusDTO[], roundAt: number): string {
  // Sem leitura não é fora do ar: um 0 aqui dispararia um alerta de queda por falha da fonte.
  const read = services.filter((s) => s.state !== 'ERROR');
  const metrics = [
    gauge(
      'monitor_sefaz_service_up',
      '1 com o serviço no ar, inclusive em contingência; 0 fora do ar ou instável. Ausente sem leitura.',
      read.map((s) => [labelsOf(s), isUp(s.state) ? 1 : 0])
    ),
    gauge(
      'monitor_sefaz_service_state',
      '1 no estado atual do serviço, 0 nos outros.',
      services.flatMap((s) =>
        serviceStateSchema.options.map((state): Sample => [
          { ...labelsOf(s), state },
          s.state === state ? 1 : 0,
        ])
      )
    ),
    gauge(
      'monitor_sefaz_service_latency_seconds',
      'Tempo de resposta na última leitura. Ausente quando a fonte não mede.',
      read.filter((s) => s.latencyMs > 0).map((s) => [labelsOf(s), s.latencyMs / 1000])
    ),
    gauge('monitor_sefaz_last_round_timestamp_seconds', 'Hora da última rodada gravada.', [
      [{}, Math.floor(roundAt / 1000)],
    ]),
  ];
  return `${metrics.join('\n')}\n`;
}

/** `/metrics`: o estado da última rodada, para o Prometheus de quem hospeda. */
export function registerMetricsRoute(app: FastifyInstance, store: StatusStore): void {
  app.get('/metrics', async (request, reply) => {
    const { env } = statusQuerySchema.parse(queryOf(request));
    const at = await lastRound(store, env);
    reply.type('text/plain; version=0.0.4; charset=utf-8');
    return renderMetrics(await store.getSnapshot(env), at);
  });
}
