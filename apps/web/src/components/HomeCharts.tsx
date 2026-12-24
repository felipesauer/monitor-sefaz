import { memo, useMemo, useState } from 'react';
import type { DocumentType } from '@monitor-sefaz/catalog';
import { PERIOD_MS } from '@monitor-sefaz/contracts/lite';
import type { HistorySeries } from '../api/DataSource.js';
import { STATE_META } from './serviceState.js';
import { isFailing } from '../lib/summary.js';
import { bucketTimeline, computeUptime } from '../lib/uptime.js';
import { DOC_LABEL, formatPercent, NO_DATA } from '../lib/labels.js';
import { formatTime, formatWeekdayHour } from '../lib/time.js';
import { Skeleton } from './Skeleton.js';

const CARD = 'flex w-full min-w-0 flex-col gap-3.5 rounded-2xl border p-5 sm:p-6';
const CARD_STYLE = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
/** Quantos documentos a linha do tempo mostra no celular antes do "Ver os 8". */
const MOBILE_DOCS = 4;
const NO_READING =
  'repeating-linear-gradient(135deg, var(--surface-2) 0 3px, var(--border) 3px 4px)';

interface ChartProps {
  /** Todas as séries do histórico; ausente enquanto carrega. */
  series?: HistorySeries;
  /** Fim da janela (ms): o horário da última coleta. */
  end?: number;
  /** O histórico não carregou: para de esperar e não afirma nada sobre ele. */
  error?: boolean;
}

/**
 * "Por documento": as últimas 24 horas de cada documento em 24 blocos de 1
 * hora, cada bloco na cor do pior estado entre as UFs, e a disponibilidade do
 * dia ao lado. O cartão tem a mesma altura carregando ou não.
 */
function DocTimelineCardImpl({
  series,
  documents,
  end = Date.now(),
  error,
}: ChartProps & { documents: readonly DocumentType[] }) {
  const loading = !series && !error;
  const rows = useMemo(() => {
    const entries = Object.entries(series ?? {});
    const periodMs = PERIOD_MS['24h'];
    return documents.map((document) => {
      const points = entries
        .filter(([id]) => id.startsWith(`${document}:`))
        .flatMap(([, pts]) => pts);
      const recent = points.filter((p) => Date.parse(p.timestamp) >= end - periodMs);
      return {
        document,
        buckets: bucketTimeline(points, end, periodMs, 24),
        uptime: computeUptime(recent, '24h').uptime,
      };
    });
  }, [series, documents, end]);
  // No celular, os quatro primeiros e um botão para o resto.
  // Um documento com problema nas 24 horas aparece sempre, mesmo fora dos quatro.
  const [expanded, setExpanded] = useState(false);
  const folded = rows.filter(
    ({ buckets }, i) => i >= MOBILE_DOCS && !buckets.some((b) => b.state && isFailing(b.state))
  ).length;

  return (
    <section className={CARD} style={CARD_STYLE} aria-labelledby="por-documento-title">
      <div>
        <h2 id="por-documento-title" className="font-display text-xl font-semibold">
          Por documento
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
          Últimas 24 horas, em blocos de 1 hora.
        </p>
      </div>
      <table className="w-full border-separate" style={{ borderSpacing: '0 8px' }}>
        <thead className="sr-only">
          <tr>
            <th scope="col">Documento</th>
            <th scope="col">Últimas 24 horas</th>
            <th scope="col">Disponibilidade</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ document, buckets, uptime }, i) => {
            const label = DOC_LABEL[document] ?? document;
            const bad = buckets.filter((b) => b.state && isFailing(b.state)).length;
            const fold = !expanded && i >= MOBILE_DOCS && bad === 0;
            return (
              <tr key={document} className={fold ? 'max-sm:hidden' : undefined}>
                <th scope="row" className="w-16 pr-3 text-left text-sm font-semibold">
                  {label}
                </th>
                <td className="p-0">
                  <div
                    className="color-mark flex h-[22px] gap-[2px]"
                    role="img"
                    aria-label={`${label}: ${error ? 'histórico não carregado' : bad === 0 ? 'nenhuma hora com problema' : `${bad} ${bad === 1 ? 'hora' : 'horas'} com problema`}`}
                  >
                    {buckets.map((b, i) => (
                      <span
                        key={i}
                        className="min-w-0 flex-1 rounded-[2px]"
                        title={
                          loading
                            ? undefined
                            : `${formatTime(b.start)}–${formatTime(b.end)} · ${b.state ? STATE_META[b.state].label : 'sem leitura'}`
                        }
                        style={{
                          background: loading
                            ? 'var(--surface-2)'
                            : b.state
                              ? STATE_META[b.state].color
                              : NO_READING,
                        }}
                      />
                    ))}
                  </div>
                </td>
                <td
                  className="w-[62px] pl-3 text-right font-mono text-[13px] tabular-nums"
                  style={{ color: 'var(--text-dim)' }}
                >
                  {loading ? (
                    <Skeleton className="h-3 w-9" />
                  ) : uptime === null ? (
                    NO_DATA
                  ) : (
                    formatPercent(uptime)
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(folded > 0 || expanded) && rows.length > MOBILE_DOCS && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="-mt-2 self-start text-sm font-semibold hover:underline sm:hidden"
          style={{ color: 'var(--link)' }}
        >
          {expanded ? 'Ver menos' : `Ver os ${rows.length} documentos`}
        </button>
      )}
    </section>
  );
}

const PROBLEM_BUCKETS = 36;

/**
 * "Serviços com problema": quantos serviços estavam fora do normal ao mesmo
 * tempo nas últimas 72 horas, em 36 barras de 2 horas.
 */
function ProblemsCardImpl({ series, end = Date.now(), error }: ChartProps) {
  const loading = !series && !error;
  const periodMs = PERIOD_MS['72h'];
  const start = end - periodMs;
  const counts = useMemo(() => {
    const size = periodMs / PROBLEM_BUCKETS;
    const failing: Set<string>[] = Array.from({ length: PROBLEM_BUCKETS }, () => new Set());
    for (const [id, pts] of Object.entries(series ?? {})) {
      for (const p of pts) {
        const t = Date.parse(p.timestamp);
        if (Number.isNaN(t) || t < start || t > end) continue;
        if (!isFailing(p.worstState ?? p.state)) continue;
        failing[Math.min(PROBLEM_BUCKETS - 1, Math.floor((t - start) / size))]!.add(id);
      }
    }
    return failing.map((set) => set.size);
  }, [series, start, end, periodMs]);
  const max = Math.max(0, ...counts);
  const step = periodMs / PROBLEM_BUCKETS;
  // Sem os dados, a hora seria a de quem montou o HTML, e a hidratação não bateria.
  const axis = (t: number) => (loading ? '\u00a0' : formatWeekdayHour(t));

  return (
    <section className={CARD} style={CARD_STYLE} aria-labelledby="com-problema-title">
      <div>
        <h2 id="com-problema-title" className="font-display text-xl font-semibold">
          Serviços com problema
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
          {loading ? (
            <Skeleton className="h-3.5 w-56 max-w-full" label="Carregando o histórico…" />
          ) : error ? (
            'Não foi possível carregar o histórico.'
          ) : max === 0 ? (
            'Nenhum serviço com problema nas últimas 72 horas.'
          ) : (
            `Quantos ao mesmo tempo, nas últimas 72 horas. O pico foi de ${max} ${max === 1 ? 'serviço' : 'serviços'}.`
          )}
        </p>
      </div>
      <div
        className="color-mark flex h-[120px] items-end gap-[3px] border-b"
        style={{ borderColor: 'var(--border)' }}
        role="img"
        aria-label={
          loading
            ? 'Carregando'
            : error
              ? 'Histórico não carregado'
              : `No máximo ${max} ${max === 1 ? 'serviço' : 'serviços'} com problema ao mesmo tempo`
        }
      >
        {counts.map((n, i) => (
          <span
            key={i}
            className={`min-w-0 flex-1 rounded-t-[3px] ${loading ? 'skeleton' : ''}`}
            title={
              loading
                ? undefined
                : `${formatWeekdayHour(start + i * step)} · ${n} ${n === 1 ? 'serviço' : 'serviços'} com problema`
            }
            style={{
              height: !loading && n ? `${Math.max(8, (n / max) * 100)}%` : '3%',
              background: loading ? undefined : n ? 'var(--slow)' : 'var(--border)',
            }}
          />
        ))}
      </div>
      <div
        className="flex justify-between text-xs tabular-nums"
        style={{ color: 'var(--text-dim)' }}
        aria-hidden="true"
      >
        <span>{axis(start)}</span>
        <span>{axis(start + periodMs / 3)}</span>
        <span>{axis(start + (2 * periodMs) / 3)}</span>
        <span>agora</span>
      </div>
    </section>
  );
}

/** Memorizados: a home redesenha por filtro e por relógio, e estes blocos só mudam com os dados. */
export const DocTimelineCard = memo(DocTimelineCardImpl);
export const ProblemsCard = memo(ProblemsCardImpl);
