import type { CSSProperties, ReactNode } from 'react';
import type { ServiceStatusDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import { isUp } from '@monitor-sefaz/contracts/lite';
import { Skeleton } from './Skeleton.js';
import { DOC_LABEL, formatLatency, formatPercent, NO_DATA } from '../lib/labels.js';
import { UpdateInfo } from './UpdateInfo.js';

interface HomeHeroProps {
  /** Ausente enquanto o resumo carrega: a faixa mantém a mesma altura. */
  summary?: SummaryDTO;
  /** Snapshot atual, para dizer quais serviços estão com problema. */
  services?: ServiceStatusDTO[];
  generatedAt?: string;
  refreshIntervalMs: number;
  /** No modo TV o texto de apresentação sai: a tela é de quem já conhece o painel. */
  tv?: boolean;
}

type Tone = 'ok' | 'warn' | 'bad' | 'loading';

const TONE_COLOR: Record<Tone, string> = {
  ok: 'var(--brand-pulse)',
  warn: 'var(--hero-warn)',
  bad: 'var(--hero-bad)',
  loading: 'var(--hero-dim)',
};

/**
 * Dentro da faixa escura, os componentes que usam --text-dim e --border (o
 * aviso de atualização) passam a usar os tons da faixa, e o "sem coleta nova"
 * usa o âmbar claro, legível sobre o fundo escuro.
 */
const HERO_SCOPE = {
  background: 'var(--hero-bg)',
  color: 'var(--hero-text)',
  '--text-dim': 'var(--hero-dim)',
  '--border': 'var(--hero-surface)',
  '--slow': 'var(--hero-warn)',
} as CSSProperties;

function headline(summary: SummaryDTO | undefined): { tone: Tone; chip: string; title: string } {
  if (!summary) {
    return { tone: 'loading', chip: 'Carregando', title: 'Lendo o status ao vivo da SEFAZ' };
  }
  const n = summary.failing;
  if (n === 0) {
    return {
      tone: 'ok',
      chip: 'Ao vivo',
      title: 'Todos os serviços da SEFAZ estão operando',
    };
  }
  const servicos = n === 1 ? '1 serviço com problema' : `${n} serviços com problema`;
  return summary.availability >= 80
    ? { tone: 'warn', chip: 'Operação parcial', title: `Operação parcial: ${servicos}` }
    : { tone: 'bad', chip: 'Instabilidade', title: `Instabilidade generalizada: ${servicos}` };
}

/**
 * A faixa escura do topo da home: o estado do país numa frase, quando foi a
 * última leitura e quatro números (no ar, disponibilidade, tempo de acesso e
 * com problema). Substitui o banner de saúde geral só na home.
 */
export function HomeHero({
  summary,
  services = [],
  generatedAt,
  refreshIntervalMs,
  tv,
}: HomeHeroProps) {
  const { tone, chip, title } = headline(summary);
  const color = TONE_COLOR[tone];

  // O mesmo isUp do summary.failing: contingência está "no ar" e não entra aqui.
  const affected = services
    .filter((s) => !isUp(s.state))
    .map((s) => `${DOC_LABEL[s.document] ?? s.document}/${s.uf}`);
  const affectedLabel =
    affected.length > 0
      ? affected.slice(0, 8).join(', ') + (affected.length > 8 ? ` +${affected.length - 8}` : '')
      : null;

  const latency =
    summary?.avgLatencyMs != null && summary.avgLatencyMs > 0
      ? formatLatency(summary.avgLatencyMs)
      : null;

  return (
    <section aria-labelledby="hero-title" style={HERO_SCOPE}>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-7 sm:py-9">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div
            className="flex min-w-0 flex-[1_1_520px] flex-col gap-2.5"
            role="status"
            aria-busy={tone === 'loading' || undefined}
          >
            <span
              className="inline-flex items-center gap-2 self-start rounded-full px-3 py-1 text-[13px] font-semibold"
              style={{ background: `color-mix(in srgb, ${color} 16%, transparent)`, color }}
            >
              <span
                aria-hidden
                className="inline-block h-2 w-2 rounded-full"
                style={{ background: color }}
              />
              {chip}
            </span>
            {/* Duas linhas reservadas no celular: o título de "carregando" e o do status
                ocupam o mesmo espaço, sem empurrar a página quando o resumo chega. */}
            <h2
              id="hero-title"
              className="min-h-[2.5em] font-display text-[28px] font-bold leading-tight sm:min-h-0 sm:text-[40px]"
              style={{ letterSpacing: '-0.02em' }}
            >
              {title}
            </h2>
            {!tv && (
              <p
                className="max-w-2xl text-[15px] leading-relaxed"
                style={{ color: 'var(--hero-dim)' }}
              >
                Acompanhe em tempo real a disponibilidade dos serviços de autorização da SEFAZ para
                os documentos fiscais eletrônicos, por estado e por UF. Os dados são consolidados a
                partir do monitoramento público da SEFAZ.
              </p>
            )}
            {affectedLabel && (
              <p className="text-sm" style={{ color: 'var(--hero-dim)' }}>
                Com problema agora: <span style={{ color }}>{affectedLabel}</span>
              </p>
            )}
          </div>
          <UpdateInfo generatedAt={generatedAt} refreshIntervalMs={refreshIntervalMs} />
        </div>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Serviços no ar">
            {summary ? (
              <>
                {summary.operational}
                <Unit> / {summary.total}</Unit>
              </>
            ) : (
              <KpiSkeleton />
            )}
          </Kpi>
          <Kpi label="Disponibilidade agora">
            {summary ? formatPercent(summary.availability) : <KpiSkeleton />}
          </Kpi>
          <Kpi label="Tempo médio de acesso">
            {latency ? (
              <>
                {latency.value}
                <Unit> {latency.unit}</Unit>
              </>
            ) : summary ? (
              NO_DATA
            ) : (
              <KpiSkeleton />
            )}
          </Kpi>
          <Kpi label="Com problema agora">{summary ? summary.failing : <KpiSkeleton />}</Kpi>
        </dl>
      </div>
    </section>
  );
}

/** No lugar do número enquanto o resumo não chega: mesma altura, sem "n/d". */
function KpiSkeleton() {
  return <Skeleton className="h-[0.85em] w-[3.2em]" />;
}

function Kpi({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-[14px] p-4 sm:p-[18px]"
      style={{ background: 'var(--hero-surface)' }}
    >
      <dt className="text-[13px]" style={{ color: 'var(--hero-dim)' }}>
        {label}
      </dt>
      <dd className="font-mono text-[26px] font-bold leading-none tabular-nums tracking-tight sm:text-[30px]">
        {children}
      </dd>
    </div>
  );
}

function Unit({ children }: { children: ReactNode }) {
  return (
    <span className="text-[15px] font-semibold" style={{ color: 'var(--hero-dim)' }}>
      {children}
    </span>
  );
}
