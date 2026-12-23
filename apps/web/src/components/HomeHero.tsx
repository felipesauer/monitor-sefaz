import { useMemo, type CSSProperties } from 'react';
import type { ServiceStatusDTO, SummaryDTO } from '@monitor-sefaz/contracts';
import { isUp } from '@monitor-sefaz/contracts/lite';
import type { HistorySeries } from '../api/DataSource.js';
import { DOC_LABEL, formatLatency, formatPercent, NO_DATA } from '../lib/labels.js';
import { compareWithYesterday, computeTrends, problems24h } from '../lib/trends.js';
import { HourStrip, Kpi, KpiStrip, KpiUnit, MiniLine, toneColor } from './Kpi.js';
import { UpdateInfo } from './UpdateInfo.js';
import { useNow } from '../hooks/useNow.js';
import { formatAge, formatDate, formatTime, isStale } from '../lib/time.js';
import { pageHref, RANKING } from '../lib/pages.js';

interface HomeHeroProps {
  /** Ausente enquanto o resumo carrega: a faixa mantém a mesma altura. */
  summary?: SummaryDTO;
  /** Snapshot atual, para dizer quais serviços estão com problema. */
  services?: ServiceStatusDTO[];
  /** O status não carregou e não há nada para mostrar: para de dizer "Carregando". */
  error?: boolean;
  generatedAt?: string;
  /** No modo TV o texto de apresentação sai: a tela é de quem já conhece o painel. */
  tv?: boolean;
  /** Histórico de 7 dias, para o contexto dos números; ausente enquanto carrega. */
  series?: HistorySeries;
}

export type Tone = 'ok' | 'warn' | 'bad' | 'loading' | 'unknown' | 'stale';

const TONE_COLOR: Record<Tone, string> = {
  ok: 'var(--brand-pulse)',
  warn: 'var(--hero-warn)',
  bad: 'var(--hero-bad)',
  loading: 'var(--hero-dim)',
  unknown: 'var(--hero-warn)',
  stale: 'var(--hero-warn)',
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
  '--text': 'var(--hero-text)',
} as CSSProperties;

const round1 = (n: number): number => Math.round(n * 10) / 10;

function headline(
  summary: SummaryDTO | undefined,
  error: boolean,
  /** Idade da leitura, quando ela passou do limite ("42 dias"). */
  staleFor: string | null
): { tone: Tone; chip: string; title: string } {
  if (!summary && error) {
    return {
      tone: 'unknown',
      chip: 'Sem leitura',
      title: 'Não foi possível ler o status agora',
    };
  }
  if (!summary) {
    return { tone: 'loading', chip: 'Carregando', title: 'Lendo o status ao vivo da SEFAZ' };
  }
  // Leitura velha não diz como a SEFAZ está agora: nem "ao vivo", nem "tudo no ar".
  if (staleFor) {
    return {
      tone: 'stale',
      chip: 'Dados desatualizados',
      title: `Sem leitura nova da SEFAZ há ${staleFor}`,
    };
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
 * A frase sob o título, como no protótipo: diz o que o título quer dizer para
 * quem emite. As quatro têm tamanho parecido, para a faixa não pular quando o
 * status chega.
 */
export function heroText(tone: Exclude<Tone, 'stale'>, failingUfs: number): string {
  if (tone === 'loading') {
    return 'Acompanhe em tempo real a autorização de NF-e, NFC-e, CT-e, MDF-e e demais documentos fiscais em todas as UFs.';
  }
  if (tone === 'unknown') {
    return 'O painel tenta de novo sozinho a cada minuto.';
  }
  if (tone === 'ok') {
    return 'Autorização de NF-e, NFC-e, CT-e, MDF-e e demais documentos funcionando em todas as UFs.';
  }
  const estados = failingUfs === 1 ? '1 estado' : `${failingUfs} estados`;
  return tone === 'warn'
    ? `${estados} com algum documento fora do normal. Nos demais, a autorização segue funcionando.`
    : `Falhas em ${estados} ao mesmo tempo. O mapa e a lista abaixo mostram os documentos afetados.`;
}

/**
 * A faixa escura do topo da home: o estado do país numa frase, quando foi a
 * última leitura e quatro números (no ar, disponibilidade, tempo de acesso e
 * com problema). Substitui o banner de saúde geral só na home.
 */
export function HomeHero({
  summary,
  services = [],
  error = false,
  generatedAt,
  tv,
  series,
}: HomeHeroProps) {
  // A hora da leitura: fecha a janela dos números e diz se eles já envelheceram.
  const end = generatedAt ? Date.parse(generatedAt) : NaN;
  const now = useNow();
  const stale = Number.isFinite(end) && isStale(end, now);
  const { tone, chip, title } = headline(summary, error, stale ? formatAge(now - end) : null);
  const loading = !summary && !error;
  // Numa leitura velha, "hoje" e "em 24 h" seriam de outro dia: os números só dizem de quando são.
  const lastReading = tone === 'stale' ? <span>Na última leitura</span> : null;
  const color = TONE_COLOR[tone];

  // O mesmo isUp do summary.failing: contingência está "no ar" e não entra aqui.
  const affected = services
    .filter((s) => !isUp(s.state))
    .map((s) => `${DOC_LABEL[s.document] ?? s.document}/${s.uf}`);
  const affectedLabel =
    affected.length > 0
      ? affected.slice(0, 8).join(', ') + (affected.length > 8 ? ` +${affected.length - 8}` : '')
      : null;

  const trends = useMemo(
    () => (series && Number.isFinite(end) ? computeTrends(series, end) : null),
    [series, end]
  );
  const comparison = trends
    ? compareWithYesterday(trends.availabilityToday, trends.availabilityYesterday)
    : null;
  const week = trends?.latency7d ? formatLatency(trends.latency7d) : null;
  // Os estados com algum serviço fora do ar ou instável agora, em ordem alfabética.
  const failingUfs = [...new Set(services.filter((s) => !isUp(s.state)).map((s) => s.uf))].sort();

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
                {tone === 'stale'
                  ? `O que aparece abaixo é de ${formatDate(end)} às ${formatTime(end)} e pode não valer mais. É o monitor que está sem atualizar: não quer dizer que a SEFAZ esteja fora do ar.`
                  : heroText(tone, failingUfs.length)}
              </p>
            )}
            {affectedLabel && (
              <p className="text-sm" style={{ color: 'var(--hero-dim)' }}>
                {stale ? 'Com problema na última leitura' : 'Com problema agora'}:{' '}
                <span style={{ color }}>{affectedLabel}</span>
              </p>
            )}
          </div>
          {/* A hora da leitura e, logo abaixo, de onde vêm os números (protótipo). */}
          <div className="flex flex-col gap-1.5 sm:items-end">
            {!(error && !summary) && <UpdateInfo generatedAt={generatedAt} />}
            <a
              href={`${pageHref(RANKING)}#como-medimos`}
              className="text-xs underline-offset-2 hover:underline"
              style={{ color: 'var(--hero-dim)' }}
            >
              Fonte: portais públicos da SEFAZ e sondas próprias
            </a>
          </div>
        </div>

        <KpiStrip>
          <Kpi
            label="Serviços no ar"
            loading={loading}
            context={
              lastReading ??
              (trends ? (
                <>
                  <HourStrip
                    states={trends.hourly}
                    label="Pior estado de cada hora nas últimas 24 horas"
                  />
                  <span>{problems24h(trends.failed24h)}</span>
                </>
              ) : (
                <span>Últimas 24 horas</span>
              ))
            }
          >
            {summary ? (
              <>
                {summary.operational}
                <KpiUnit> / {summary.total}</KpiUnit>
              </>
            ) : (
              NO_DATA
            )}
          </Kpi>
          <Kpi
            label="Disponibilidade agora"
            loading={loading}
            context={
              lastReading ??
              (trends?.availabilityToday != null ? (
                <span>
                  Hoje {formatPercent(round1(trends.availabilityToday))}
                  {comparison && (
                    <>
                      ,{' '}
                      <span
                        style={
                          comparison.tone === 'neutral'
                            ? undefined
                            : { color: toneColor(comparison.tone) }
                        }
                      >
                        {comparison.text}
                      </span>
                    </>
                  )}
                </span>
              ) : (
                <span>Leitura mais recente</span>
              ))
            }
          >
            {summary ? formatPercent(summary.availability) : NO_DATA}
          </Kpi>
          <Kpi
            label="Tempo médio de acesso"
            loading={loading}
            context={
              lastReading ??
              (trends ? (
                <>
                  <MiniLine
                    values={trends.latencyHourly}
                    label="Tempo de acesso hora a hora nas últimas 24 horas"
                  />
                  {week && (
                    <span>
                      7 dias: {week.value} {week.unit}
                    </span>
                  )}
                </>
              ) : (
                <span>Média dos serviços</span>
              ))
            }
          >
            {latency ? (
              <>
                {latency.value}
                <KpiUnit> {latency.unit}</KpiUnit>
              </>
            ) : (
              NO_DATA
            )}
          </Kpi>
          <Kpi
            label="Com problema agora"
            loading={loading}
            tone={summary ? (summary.failing === 0 ? 'ok' : 'bad') : undefined}
            context={
              lastReading ??
              (failingUfs.length === 0 ? (
                summary && <span>Todos os estados operando</span>
              ) : (
                <span className="min-w-0">
                  {failingUfs.slice(0, 5).map((uf, i) => (
                    <span key={uf}>
                      {i > 0 && ', '}
                      <a
                        href={`${import.meta.env.BASE_URL}sefaz-${uf.toLowerCase()}/`}
                        className="underline underline-offset-2"
                        style={{ color: 'var(--hero-text)' }}
                      >
                        {uf}
                      </a>
                    </span>
                  ))}
                  {failingUfs.length > 5 && ` e mais ${failingUfs.length - 5}`}
                </span>
              ))
            }
          >
            {!summary ? NO_DATA : summary.failing === 0 ? 'Nenhum' : summary.failing}
          </Kpi>
        </KpiStrip>
      </div>
    </section>
  );
}
