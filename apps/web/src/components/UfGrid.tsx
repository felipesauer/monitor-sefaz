import type { ServiceStatusDTO, ServiceStateValue } from '@monitor-sefaz/contracts';
import { averageLatency } from '@monitor-sefaz/contracts/lite';
import { ALL_UFS, DocumentType, UF_INFO, type UF } from '@monitor-sefaz/catalog';
import { DOC_LABEL, authorizerLabel, formatLatency, NO_DATA } from '../lib/labels.js';
import { pageHref } from '../lib/pages.js';
import { ufAuthorizations } from '../lib/ufFacts.js';
import { STATE_META, STATE_SEVERITY, needsAttention, stateTextColor } from './serviceState.js';
import { StateMark, StateSuffix } from './StateMark.js';
import { Skeleton } from './Skeleton.js';

interface UfGridProps {
  /** Serviços da última leitura (já no recorte de documento); vazio enquanto carrega. */
  services: readonly ServiceStatusDTO[];
  /** Documentos que os filtros deixam ver, na ordem dos chips. */
  documents: readonly DocumentType[];
  /** Estados que os filtros deixam ver. */
  ufs: readonly UF[];
  loading?: boolean;
  /** Só os estados com algum serviço fora do normal ("sem leitura" não conta). */
  onlyProblems?: boolean;
}

const flagSrc = (uf: string) => `${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`;

interface UfCard {
  uf: UF;
  worst: ServiceStateValue | null;
  byDoc: Map<string, ServiceStateValue>;
  attention: boolean;
  latencyMs: number | null;
}

/**
 * A grade "Todos os estados" da home: um cartão por UF com
 * a bandeira, o pior estado, um chip por documento e o tempo médio de acesso.
 * Cada cartão leva à página do estado, e a grade vai no HTML pré-renderizado
 * (com "Carregando…" no lugar do estado), então é também o caminho do
 * buscador da home para as 27 páginas.
 */
export function UfGrid({ services, documents, ufs, loading, onlyProblems }: UfGridProps) {
  const cards: UfCard[] = ufs.map((uf) => {
    const mine = services.filter((s) => s.uf === uf);
    const worst = mine.reduce<ServiceStateValue | null>(
      (w, s) => (w === null || STATE_SEVERITY[s.state] > STATE_SEVERITY[w] ? s.state : w),
      null
    );
    return {
      uf,
      worst,
      byDoc: new Map(mine.map((s) => [s.document, s.state])),
      attention: mine.some((s) => needsAttention(s.state)),
      latencyMs: averageLatency(
        mine.map((s) => s.latencyMs).filter((ms): ms is number => ms != null)
      ),
    };
  });
  const shown = (onlyProblems && !loading ? cards.filter((c) => c.attention) : cards).sort(
    (a, b) =>
      (b.worst ? STATE_SEVERITY[b.worst] : 0) - (a.worst ? STATE_SEVERITY[a.worst] : 0) ||
      UF_INFO[a.uf].nome.localeCompare(UF_INFO[b.uf].nome, 'pt-BR')
  );

  if (shown.length === 0) {
    return (
      <p className="rounded-2xl border p-5 text-sm" style={{ color: 'var(--text-dim)' }}>
        {ufs.length < ALL_UFS.length
          ? 'Nenhum dos estados escolhidos com problema agora.'
          : 'Nenhum estado com problema agora.'}
      </p>
    );
  }

  return (
    <ul
      aria-busy={loading || undefined}
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
    >
      {shown.map((card) => (
        // Fora da tela, o card não passa por estilo e layout (content-visibility):
        // no celular são 27 cards empilhados, quase todos abaixo da dobra.
        <li key={card.uf} className="uf-card-deferred [content-visibility:auto]">
          <Card card={card} documents={documents} loading={loading} />
        </li>
      ))}
    </ul>
  );
}

function Card({
  card: { uf, worst, byDoc, latencyMs },
  documents,
  loading,
}: {
  card: UfCard;
  documents: readonly DocumentType[];
  loading?: boolean;
}) {
  const name = UF_INFO[uf].nome;
  const color = worst ? STATE_META[worst].color : 'var(--border)';
  const nfe = ufAuthorizations(uf).find((a) => a.document === DocumentType.NFe);
  const latency = latencyMs != null && latencyMs > 0 ? formatLatency(latencyMs) : null;
  const chip = loading ? (
    <Skeleton className="h-3 w-14" />
  ) : worst ? (
    STATE_META[worst].label
  ) : (
    'Sem leitura'
  );

  return (
    <a
      href={pageHref({ kind: 'uf', uf })}
      className="flex h-full flex-col gap-3 rounded-2xl border p-4 transition-shadow hover:shadow-[var(--shadow-lift)]"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)', color: 'var(--text)' }}
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-2.5">
          <img
            src={flagSrc(uf)}
            alt=""
            width={30}
            height={21}
            loading="lazy"
            className="h-[21px] w-[30px] shrink-0 rounded-[3px] object-cover"
            style={{ boxShadow: '0 0 0 1px var(--border)' }}
          />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="font-mono text-xl font-bold">{uf}</span>
            <span className="truncate text-xs" style={{ color: 'var(--text-dim)' }}>
              {name}
            </span>
          </span>
        </span>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold"
          style={{
            background: `color-mix(in srgb, ${color} 16%, var(--surface))`,
            color: worst ? stateTextColor(color) : 'var(--text-dim)',
          }}
        >
          {chip}
        </span>
      </span>
      <span className="flex flex-wrap gap-1.5">
        {documents.map((doc) => {
          const state = byDoc.get(doc);
          const label = DOC_LABEL[doc] ?? doc;
          return (
            <span
              key={doc}
              title={`${label}: ${state ? STATE_META[state].label : loading ? 'carregando' : 'sem leitura'}`}
              className={`flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs ${state && needsAttention(state) ? 'font-bold' : ''}`}
              style={{ background: 'var(--surface-2)' }}
            >
              <StateMark state={state} />
              <span>
                {label}
                <StateSuffix state={state} />
              </span>
            </span>
          );
        })}
      </span>
      <span
        className="mt-auto flex justify-between gap-2 text-xs"
        style={{ color: 'var(--text-dim)' }}
      >
        <span>NF-e: {nfe ? authorizerLabel(nfe.authorizer) : NO_DATA}</span>
        <span className="font-mono">
          {loading ? (
            <Skeleton className="h-3 w-10" label="" />
          ) : latency ? (
            `${latency.value} ${latency.unit}`
          ) : (
            NO_DATA
          )}
        </span>
      </span>
    </a>
  );
}
