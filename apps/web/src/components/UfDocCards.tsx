import type { HistoryPointDTO, ServiceStatusDTO, UptimeDailyDTO } from '@monitor-sefaz/contracts';
import { uptimeDay } from '@monitor-sefaz/contracts/lite';
import { Sparkline } from './Sparkline.js';
import { STATE_META, stateTextColor } from './serviceState.js';
import { DOC_LABEL, formatLatency } from '../lib/labels.js';
import { Skeleton } from './Skeleton.js';

const DAY_MS = 86_400_000;
const PERCENT = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

/** Um dia da barra: a fração de leituras no ar, ou `null` sem leitura. */
export interface DayUptime {
  day: string;
  ratio: number | null;
}

/**
 * Os últimos `days` dias de um serviço, do mais antigo para hoje, pelo
 * `uptime-daily.json`. O último dia é o da última coleta incorporada.
 */
export function lastDays(daily: UptimeDailyDTO, id: string, days = 30): DayUptime[] {
  const end = Date.parse(daily.updatedAt);
  return Array.from({ length: days }, (_, i) => {
    const day = uptimeDay(end - (days - 1 - i) * DAY_MS);
    const counter = daily.days[day]?.[id];
    return { day, ratio: counter && counter[1] > 0 ? counter[0] / counter[1] : null };
  });
}

/** A disponibilidade somada dos dias com leitura, ou `null` sem nenhum. */
export function overallUptime(days: readonly DayUptime[], daily: UptimeDailyDTO, id: string) {
  let up = 0;
  let total = 0;
  for (const { day } of days) {
    const counter = daily.days[day]?.[id];
    if (!counter) continue;
    up += counter[0];
    total += counter[1];
  }
  return total > 0 ? up / total : null;
}

/** Cor do dia: todo no ar, quase todo (≥ 99%) ou com queda de verdade. */
function dayColor(ratio: number | null): string | null {
  if (ratio === null) return null;
  if (ratio >= 1) return 'var(--ok)';
  if (ratio >= 0.99) return 'var(--slow)';
  return 'var(--down)';
}

const CARD =
  'flex h-full w-full min-w-0 flex-col gap-3 rounded-2xl border p-[18px] text-left transition-shadow';
const CARD_STYLE = {
  background: 'var(--surface)',
  boxShadow: 'var(--shadow)',
  color: 'var(--text)',
};
const dim = { color: 'var(--text-dim)' };

function DayBar({ days }: { days: DayUptime[] }) {
  const empty = days.filter((d) => d.ratio === null).length;
  const bad = days.filter((d) => d.ratio !== null && d.ratio < 1).length;
  return (
    <span
      className="color-mark flex h-4 w-full gap-[2px]"
      role="img"
      aria-label={`Últimos ${days.length} dias: ${bad === 0 ? 'nenhum dia com queda' : `${bad} ${bad === 1 ? 'dia' : 'dias'} com queda ou instabilidade`}${empty ? `, ${empty} sem leitura` : ''}`}
    >
      {days.map(({ day, ratio }) => {
        const color = dayColor(ratio);
        return (
          <span
            key={day}
            className="min-w-0 flex-1 rounded-[2px]"
            title={`${day.split('-').reverse().join('/')} · ${ratio === null ? 'sem leitura' : `${PERCENT.format(ratio * 100)}% no ar`}`}
            style={
              color
                ? { background: color }
                : {
                    background:
                      'repeating-linear-gradient(135deg, var(--surface-2) 0 3px, var(--border) 3px 4px)',
                  }
            }
          />
        );
      })}
    </span>
  );
}

function DocCard({
  service,
  spark = [],
  daily,
  onSelect,
}: {
  service: ServiceStatusDTO;
  spark?: HistoryPointDTO[];
  daily?: UptimeDailyDTO;
  onSelect: (service: ServiceStatusDTO) => void;
}) {
  const meta = STATE_META[service.state];
  const values = spark.filter((p) => p.latencyMs >= 0).map((p) => p.latencyMs);
  // O mesmo número do card antigo: o último ponto da série, ou o snapshot.
  const latency = formatLatency(values.at(-1) ?? service.latencyMs);
  const days = daily ? lastDays(daily, service.id) : null;
  const overall = days && daily ? overallUptime(days, daily, service.id) : null;
  const label = DOC_LABEL[service.document] ?? service.document;

  return (
    <button
      type="button"
      onClick={() => onSelect(service)}
      className={`${CARD} hover:shadow-[var(--shadow-lift)]`}
      style={CARD_STYLE}
      title={`${label}: ver detalhes`}
    >
      <span className="flex w-full flex-wrap items-center justify-between gap-2">
        <span className="text-base font-bold">{label}</span>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
          style={{
            background: `color-mix(in srgb, ${meta.color} 16%, var(--surface))`,
            color: stateTextColor(meta.color),
          }}
        >
          <span
            className="color-mark h-1.5 w-1.5 rounded-full"
            style={{ background: meta.color }}
          />
          {meta.label}
        </span>
      </span>
      <span className="flex w-full items-end justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-xs" style={dim}>
            Tempo de acesso
          </span>
          <span className="font-mono text-[26px] font-bold leading-tight">
            {latency.value}
            <span className="text-[13px] font-normal" style={dim}>
              {' '}
              {latency.unit}
            </span>
          </span>
        </span>
        <span className="h-10 w-[140px] max-w-[50%]" aria-hidden>
          <Sparkline
            values={values}
            color={meta.color}
            gradientId={`doc-spark-${service.id.replace(':', '-')}`}
          />
        </span>
      </span>
      {days && (
        <span className="flex w-full flex-col gap-1">
          <DayBar days={days} />
          <span className="flex justify-between text-[11px]" style={dim}>
            <span>30 dias atrás</span>
            {overall !== null && (
              <span className="font-mono">{PERCENT.format(overall * 100)}% no ar</span>
            )}
            <span>hoje</span>
          </span>
        </span>
      )}
    </button>
  );
}

function PlaceholderCard({ document, loading }: { document: string; loading: boolean }) {
  return (
    <div
      className={CARD}
      style={CARD_STYLE}
      aria-busy={loading || undefined}
      title={loading ? undefined : 'A fonte pública não traz este documento no estado.'}
    >
      <span className="flex w-full flex-wrap items-center justify-between gap-2">
        <span className="text-base font-bold">{DOC_LABEL[document] ?? document}</span>
        <span
          className="rounded-full px-2 py-0.5 text-xs font-semibold"
          style={{ background: 'var(--surface-2)', ...dim }}
        >
          {loading ? <Skeleton className="h-3 w-14" /> : 'Sem leitura'}
        </span>
      </span>
      <span className="text-[13px]" style={dim}>
        {loading ? (
          <Skeleton className="h-3 w-40 max-w-full" label="" />
        ) : (
          'A fonte pública não traz este documento no estado.'
        )}
      </span>
    </div>
  );
}

/** Um terço da linha no desktop, metade no tablet, inteira no celular; cresce para fechar a última linha. */
const CELL =
  'min-w-0 grow basis-full sm:basis-[calc((100%-0.75rem)/2)] lg:basis-[calc((100%-1.5rem)/3)]';

interface UfDocCardsProps {
  documents: readonly string[];
  services: readonly ServiceStatusDTO[];
  series?: Record<string, HistoryPointDTO[]>;
  daily?: UptimeDailyDTO;
  loading?: boolean;
  onSelect: (service: ServiceStatusDTO) => void;
}

/**
 * Um cartão por documento na página do estado: o estado agora, o tempo de
 * acesso com a linha das últimas leituras e a barra dos últimos 30 dias.
 * Os documentos sem leitura no estado vão juntos numa linha só, embaixo da
 * grade, em vez de um cartão vazio cada.
 */
export function UfDocCards({
  documents,
  services,
  series = {},
  daily,
  loading = false,
  onSelect,
}: UfDocCardsProps) {
  const byDoc = new Map<string, ServiceStatusDTO>(services.map((s) => [s.document, s]));
  const read = loading ? [] : documents.filter((d) => byDoc.has(d));
  const missing = loading ? [] : documents.filter((d) => !byDoc.has(d));
  // Enquanto carrega, um cartão por documento guarda o espaço da grade.
  const cards = loading ? documents : read;
  return (
    <div className="flex flex-col gap-3">
      {cards.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {cards.map((d) => {
            const service = byDoc.get(d);
            return (
              // Os cartões da última linha crescem até fechar a linha, para
              // nenhum ficar sozinho num terço da largura.
              <li key={d} className={CELL}>
                {service && !loading ? (
                  <DocCard
                    service={service}
                    spark={series[service.id]}
                    daily={daily}
                    onSelect={onSelect}
                  />
                ) : (
                  <PlaceholderCard document={d} loading={loading} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {missing.length > 0 && (
        <p
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border px-4 py-3 text-[13px]"
          style={{ background: 'var(--surface)', ...dim }}
        >
          <span className="font-semibold" style={{ color: 'var(--text)' }}>
            Sem leitura neste estado:
          </span>
          {missing.map((d) => (
            <span
              key={d}
              className="rounded-md px-1.5 py-0.5 font-semibold"
              style={{ background: 'var(--surface-2)', color: 'var(--text)' }}
            >
              {DOC_LABEL[d] ?? d}
            </span>
          ))}
          <span>
            A fonte pública não traz {missing.length > 1 ? 'esses documentos' : 'este documento'} no
            estado.
          </span>
        </p>
      )}
    </div>
  );
}
