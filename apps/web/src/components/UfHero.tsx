import type { ReactNode } from 'react';
import type { UF } from '@monitor-sefaz/catalog';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { averageLatency, isUp } from '@monitor-sefaz/contracts/lite';
import { DOC_LABEL, UF_NAME, authorizerLabel, formatLatency, inUf, ofUf } from '../lib/labels.js';
import { STATE_META, STATE_SEVERITY, stateTextColor } from './serviceState.js';
import { UpdateInfo } from './UpdateInfo.js';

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
  refreshIntervalMs: number;
  /**
   * Início da ocorrência mais recente da UF nos últimos 90 dias: `null` quando
   * não houve nenhuma, `undefined` enquanto o arquivo de ocorrências carrega.
   */
  lastIncidentAt?: number | null;
  /** Agora, pelo relógio do arquivo de ocorrências (para "há N dias"). */
  now: number;
  /** SVC para onde vai a NF-e da UF em contingência (código do catálogo). */
  nfeContingency: string | null;
}

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

function since(start: number, now: number): string {
  const days = Math.floor((now - start) / 86_400_000);
  if (days <= 0) return 'hoje';
  if (days === 1) return 'ontem';
  return `há ${days} dias`;
}

/**
 * O topo da página do estado, como no protótipo: a bandeira com o ponto do
 * estado atual, o título, uma linha com o que está acontecendo e quatro
 * números (no ar, tempo de acesso, última queda e a contingência da NF-e).
 * Carregando, guarda o mesmo desenho com "—", para a página não pular.
 */
export function UfHero({
  uf,
  breadcrumb,
  intro,
  services,
  loading,
  error,
  generatedAt,
  refreshIntervalMs,
  lastIncidentAt,
  now,
  nfeContingency,
}: UfHeroProps) {
  const name = UF_NAME[uf] ?? uf;
  // Mesmo critério do banner da home: contingência está no ar, não é problema.
  const failing = services.filter((s) => !isUp(s.state));
  const worst = failing.reduce<ServiceStatusDTO | undefined>(
    (w, s) => (!w || STATE_SEVERITY[s.state] > STATE_SEVERITY[w.state] ? s : w),
    undefined
  );
  const dot = loading
    ? 'var(--border)'
    : worst
      ? STATE_META[worst.state].color
      : services.length > 0
        ? 'var(--ok)'
        : 'var(--border)';
  const latencyMs = averageLatency(
    services.map((s) => s.latencyMs).filter((ms): ms is number => ms != null)
  );
  const latency = latencyMs != null && latencyMs > 0 ? formatLatency(latencyMs) : null;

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
                      : worst
                        ? `Há serviços com problema ${inUf(uf)} agora: ${services.length - failing.length} de ${services.length} no ar`
                        : `Todos os ${services.length} serviços ${ofUf(uf)} estão no ar`}
              </p>
            </div>
          </div>
          <UpdateInfo generatedAt={generatedAt} refreshIntervalMs={refreshIntervalMs} />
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

        <p className="max-w-3xl text-sm leading-relaxed" style={{ color: 'var(--text-dim)' }}>
          {intro}
        </p>

        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi label="Serviços no ar">
            {loading || services.length === 0 ? (
              '—'
            ) : (
              <>
                {services.length - failing.length}
                <Unit> / {services.length}</Unit>
              </>
            )}
          </Kpi>
          <Kpi label="Tempo médio de acesso">
            {latency && !loading ? (
              <>
                {latency.value}
                <Unit> {latency.unit}</Unit>
              </>
            ) : (
              '—'
            )}
          </Kpi>
          <Kpi label="Última queda" small>
            {lastIncidentAt === undefined
              ? '—'
              : lastIncidentAt === null
                ? 'Nenhuma em 90 dias'
                : since(lastIncidentAt, now)}
          </Kpi>
          <Kpi label="Contingência da NF-e" small>
            {nfeContingency ? authorizerLabel(nfeContingency) : 'Sem SVC'}
          </Kpi>
        </dl>
      </div>
    </section>
  );
}

function Kpi({ label, small, children }: { label: string; small?: boolean; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border p-3.5">
      <dt className="text-[13px]" style={{ color: 'var(--text-dim)' }}>
        {label}
      </dt>
      <dd
        className={`flex min-h-[30px] items-end font-display font-bold leading-none tabular-nums ${small ? 'text-lg sm:text-xl' : 'text-[22px] sm:text-[26px]'}`}
      >
        <span>{children}</span>
      </dd>
    </div>
  );
}

function Unit({ children }: { children: ReactNode }) {
  return (
    <span className="text-sm font-semibold" style={{ color: 'var(--text-dim)' }}>
      {children}
    </span>
  );
}
