import { useMemo, type ReactNode } from 'react';
import type { UF } from '@monitor-sefaz/catalog';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { averageLatency } from '@monitor-sefaz/contracts/lite';
import {
  DOC_LABEL,
  UF_NAME,
  authorizerLabel,
  formatLatency,
  inUf,
  ofUf,
  NO_DATA,
} from '../lib/labels.js';
import { STATE_META, STATE_SEVERITY, stateTextColor } from './serviceState.js';
import { UpdateInfo } from './UpdateInfo.js';
import { HourStrip, Kpi, KpiStrip, KpiUnit, MiniLine } from './Kpi.js';
import type { HistorySeries } from '../api/DataSource.js';
import type { Incident } from '../lib/incidents.js';
import { brasiliaMidnight, computeTrends, problems24h } from '../lib/trends.js';
import { formatDate, formatDateTime, formatDuration, formatTime, isStale } from '../lib/time.js';
import { useNow } from '../hooks/useNow.js';
import { isFailing } from '../lib/summary.js';
import { contingencyNames } from '../lib/contingencyNow.js';
import { CONTINGENCY, pageHref } from '../lib/pages.js';

interface UfHeroProps {
  uf: UF;
  /** Trilha de navegação, acima da bandeira. */
  breadcrumb: ReactNode;
  /** Texto de apresentação, sob o título (é o que os buscadores leem). */
  intro: ReactNode;
  /** Serviços da UF na última leitura; vazio enquanto carrega. */
  services: ServiceStatusDTO[];
  loading: boolean;
  /** A leitura falhou (a página mostra o aviso de erro mais abaixo). */
  error?: boolean;
  generatedAt?: string;
  /**
   * Início da ocorrência mais recente da UF no período do arquivo: `null` quando
   * não houve nenhuma, `undefined` enquanto o arquivo de ocorrências carrega.
   */
  lastIncidentAt?: number | null;
  /** O arquivo de ocorrências não carregou ou não existe: não dá para dizer quando foi. */
  lastIncidentUnknown?: boolean;
  /** O período que o arquivo cobre: "em 90 dias" ou "desde 14/12". */
  incidentPeriod: string;
  /** A ocorrência mais recente da UF (documento e duração), quando houve. */
  lastIncident?: Incident | null;
  /** Histórico de 3 dias de todas as séries; a faixa usa só as da UF. */
  series?: HistorySeries;
  /** Agora, pelo relógio do arquivo de ocorrências (para "há N dias"). */
  now: number;
  /** SVC para onde vai a NF-e da UF em contingência (código do catálogo). */
  nfeContingency: string | null;
  /** O SVC da NF-e fica ativo por tempo indeterminado na UF. */
  nfeContingencyAlwaysActive?: boolean;
  /** Botões ao lado da hora da leitura (copiar o link, ir para o que fazer). */
  actions?: ReactNode;
}

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

/**
 * Há quanto tempo foi a última queda, pelo dia de Brasília: "agora",
 * "há 40 min", "há 5 h" no mesmo dia, "ontem" e "há 3 dias". Antes contava
 * blocos de 24 horas e chamava de "hoje" uma queda da tarde anterior.
 */
function since(start: number, now: number): string {
  const days = Math.round((brasiliaMidnight(now) - brasiliaMidnight(start)) / 86_400_000);
  if (days <= 0) {
    const min = Math.floor((now - start) / 60_000);
    if (min < 1) return 'agora';
    return min < 60 ? `há ${min} min` : `há ${Math.floor(min / 60)} h`;
  }
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

/**
 * O topo da página do estado, como no protótipo: a bandeira com o ponto do
 * estado atual, o título, uma linha com o que está acontecendo e quatro
 * números (no ar, tempo de acesso, última queda e a contingência da NF-e).
 * Carregando, esqueletos guardam o mesmo desenho, para a página não pular.
 */
export function UfHero({
  uf,
  breadcrumb,
  intro,
  services,
  loading,
  error,
  generatedAt,
  lastIncidentAt,
  lastIncident,
  lastIncidentUnknown = false,
  incidentPeriod,
  series,
  now,
  nfeContingency,
  nfeContingencyAlwaysActive = false,
  actions,
}: UfHeroProps) {
  const end = generatedAt ? Date.parse(generatedAt) : NaN;
  // Leitura velha: a frase diz de quando ela é, e o ponto perde o verde.
  const clock = useNow();
  const stale = Number.isFinite(end) && isStale(end, clock);
  const trends = useMemo(
    () =>
      series && Number.isFinite(end)
        ? computeTrends(series, end, (id) => id.endsWith(`:${uf}`))
        : null,
    [series, end, uf]
  );
  const recent = trends?.latency3d ? formatLatency(trends.latency3d) : null;
  const name = UF_NAME[uf] ?? uf;
  // Mesmo critério do topo da home: contingência está no ar, e "sem leitura" é a
  // fonte do monitor que não respondeu. Nenhuma das duas é problema da SEFAZ.
  const failing = services.filter((s) => isFailing(s.state));
  const unread = services.filter((s) => s.state === 'ERROR');
  const up = services.length - failing.length - unread.length;
  const worst = failing.reduce<ServiceStatusDTO | undefined>(
    (w, s) => (!w || STATE_SEVERITY[s.state] > STATE_SEVERITY[w.state] ? s : w),
    undefined
  );
  const contingencies = contingencyNames(services, false);
  const dot =
    loading || stale
      ? 'var(--border)'
      : worst
        ? STATE_META[worst.state].color
        : unread.length > 0
          ? STATE_META.ERROR.color
          : contingencies.length > 0
            ? STATE_META.CONTINGENCY.color
            : services.length > 0
              ? 'var(--ok)'
              : 'var(--border)';
  const latencyMs = averageLatency(
    services.map((s) => s.latencyMs).filter((ms): ms is number => ms != null)
  );
  const latency = latencyMs != null && latencyMs > 0 ? formatLatency(latencyMs) : null;
  const nfeInContingency = services.some((s) => s.document === 'NFe' && s.state === 'CONTINGENCY');

  return (
    <section
      aria-labelledby="uf-title"
      className="border-b"
      style={{ background: 'var(--surface)' }}
    >
      <div className="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:py-7">
        {breadcrumb}
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="flex min-w-0 items-center gap-4 sm:gap-5">
            <span className="relative flex shrink-0">
              <img
                src={flagSrc(uf)}
                alt={`Bandeira de ${name}`}
                width={96}
                height={67}
                className="h-[46px] w-[66px] rounded-lg object-cover sm:h-[67px] sm:w-[96px] sm:rounded-[10px]"
                style={{ boxShadow: '0 0 0 1px var(--border), var(--shadow-lift)' }}
              />
              <span
                aria-hidden
                className="absolute -bottom-1.5 -right-1.5 h-4 w-4 rounded-full border-[3px]"
                style={{ background: dot, borderColor: 'var(--surface)' }}
              />
            </span>
            <div className="min-w-0">
              <h1 id="uf-title" className="text-2xl font-bold leading-tight sm:text-[34px]">
                {`Status da SEFAZ-${uf} agora`}
              </h1>
              <p
                role="status"
                aria-busy={loading || undefined}
                className="mt-1 min-h-5 text-sm sm:text-[15px]"
                style={{ color: 'var(--text-dim)' }}
              >
                {loading
                  ? 'Carregando o status ao vivo…'
                  : error
                    ? 'Não foi possível ler o status agora.'
                    : services.length === 0
                      ? `A última leitura não trouxe serviços ${ofUf(uf)}.`
                      : stale
                        ? `Na leitura de ${formatDate(end)} às ${formatTime(end)}, ${up} de ${services.length} serviços estavam no ar`
                        : worst
                          ? `Há serviços com problema ${inUf(uf)} agora: ${up} de ${services.length} no ar`
                          : up === 0
                            ? `Nenhum serviço ${ofUf(uf)} com leitura agora`
                            : unread.length > 0
                              ? `Nenhum problema nos serviços lidos ${ofUf(uf)}: ${up} no ar e ${unread.length} sem leitura`
                              : `Todos os ${services.length} serviços ${ofUf(uf)} estão no ar${contingencies.length > 0 ? `, ${contingencies.length} em contingência` : ''}`}
              </p>
            </div>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
            {!error && <UpdateInfo generatedAt={generatedAt} />}
          </div>
        </div>

        {worst && (
          <p className="text-sm">
            Com problema:{' '}
            <span style={{ color: stateTextColor(STATE_META[worst.state].color) }}>
              {failing
                .map((s) => `${DOC_LABEL[s.document] ?? s.document} (${STATE_META[s.state].label})`)
                .join(', ')}
            </span>
            .
          </p>
        )}

        {contingencies.length > 0 && (
          <p className="text-sm">
            {stale ? 'Em contingência na última leitura' : 'Em contingência'}:{' '}
            <span style={{ color: stateTextColor(STATE_META.CONTINGENCY.color) }}>
              {contingencies.join(', ')}
            </span>
            . Para emitir, mude o emissor para a contingência.{' '}
            <a href={pageHref(CONTINGENCY)} className="underline" style={{ color: 'var(--link)' }}>
              O que fazer
            </a>
          </p>
        )}

        {unread.length > 0 && (
          <p className="text-sm">
            Sem leitura: {unread.map((s) => DOC_LABEL[s.document] ?? s.document).join(', ')}. A
            falha é da fonte do monitor e não quer dizer que a SEFAZ esteja fora do ar.
          </p>
        )}

        <p className="max-w-3xl text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
          {intro}
        </p>

        <KpiStrip>
          <Kpi
            label="Serviços no ar"
            loading={loading}
            tone={!loading && services.length > 0 && failing.length > 0 ? 'bad' : undefined}
            context={
              trends ? (
                <>
                  <HourStrip
                    states={trends.hourly}
                    label={`Pior estado de cada hora ${inUf(uf)} nas últimas 24 horas`}
                  />
                  <span>{problems24h(trends.failed24h)}</span>
                </>
              ) : (
                <span>Últimas 24 horas</span>
              )
            }
          >
            {services.length === unread.length ? (
              NO_DATA
            ) : (
              <>
                {up}
                <KpiUnit> / {services.length}</KpiUnit>
              </>
            )}
          </Kpi>
          <Kpi
            label="Tempo médio de acesso"
            loading={loading}
            context={
              trends ? (
                <>
                  <MiniLine
                    values={trends.latencyHourly}
                    label={`Tempo de acesso hora a hora ${inUf(uf)} nas últimas 24 horas`}
                  />
                  {recent && (
                    <span>
                      3 dias: {recent.value} {recent.unit}
                    </span>
                  )}
                </>
              ) : (
                <span>Média dos documentos</span>
              )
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
            label="Última queda"
            small
            loading={lastIncidentAt === undefined && !lastIncidentUnknown}
            tone={lastIncidentAt === null ? 'ok' : undefined}
            context={
              lastIncident ? (
                <span>
                  {DOC_LABEL[lastIncident.document] ?? lastIncident.document},{' '}
                  {lastIncident.end === null
                    ? 'ainda em andamento'
                    : lastIncident.lastReadAt !== undefined
                      ? `sem leitura desde ${formatDateTime(lastIncident.lastReadAt)}`
                      : `durou ${formatDuration(lastIncident.end - lastIncident.start)}`}
                </span>
              ) : (
                <span>Nas ocorrências registradas</span>
              )
            }
          >
            {lastIncidentAt === undefined
              ? NO_DATA
              : lastIncidentAt === null
                ? `Nenhuma ${incidentPeriod}`
                : since(lastIncidentAt, now)}
          </Kpi>
          <Kpi
            label="Contingência da NF-e"
            small
            context={
              <span>
                {loading
                  ? 'Para onde a NF-e vai'
                  : nfeInContingency
                    ? 'Em uso agora'
                    : nfeContingencyAlwaysActive
                      ? 'Ativo por tempo indeterminado'
                      : nfeContingency
                        ? 'Fora de uso agora'
                        : 'O estado não usa SVC'}
              </span>
            }
          >
            {nfeContingency ? authorizerLabel(nfeContingency) : 'Sem SVC'}
          </Kpi>
        </KpiStrip>
      </div>
    </section>
  );
}
