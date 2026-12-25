import type { DocumentType, UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import {
  needsAttention,
  STATE_META,
  STATE_PHRASE,
  STATE_SEVERITY,
  stateTextColor,
} from './serviceState.js';
import { DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { isFailing } from '../lib/summary.js';

interface MapDetailProps {
  /** O estado em foco no mapa (mouse ou teclado). */
  uf: UF;
  services: ServiceStatusDTO[];
  documents: readonly DocumentType[];
  loading?: boolean;
}

const worstOf = (list: ServiceStatusDTO[]): ServiceStateValue | null =>
  list.reduce<ServiceStateValue | null>(
    (w, s) => (!w || STATE_SEVERITY[s.state] > STATE_SEVERITY[w] ? s.state : w),
    null
  );

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Os documentos com problema, em uma frase: "NFC-e instável; MDF-e fora do ar". */
export function problemsOf(own: readonly ServiceStatusDTO[]): string | null {
  const groups = new Map<ServiceStateValue, string[]>();
  for (const s of own) {
    if (!needsAttention(s.state)) continue;
    groups.set(s.state, [...(groups.get(s.state) ?? []), DOC_LABEL[s.document] ?? s.document]);
  }
  if (groups.size === 0) return null;
  return [...groups.entries()]
    .sort(([a], [b]) => STATE_SEVERITY[b] - STATE_SEVERITY[a])
    .map(([state, docs]) => `${docs.join(', ')} ${STATE_PHRASE[state]}`)
    .join('; ');
}

/**
 * O cartão que flutua sobre o mapa enquanto um estado está sob o mouse ou o
 * foco: a bandeira, o resumo e um ponto por documento. Os documentos com
 * problema vêm por extenso embaixo. É só uma prévia: o clique no estado abre
 * a página dele.
 */
export function MapDetail({ uf, services, documents, loading }: MapDetailProps) {
  const name = UF_NAME[uf] ?? uf;
  const own = services.filter((s) => s.uf === uf);
  const worst = worstOf(own);
  const failing = own.filter((s) => isFailing(s.state)).length;
  const unread = own.filter((s) => s.state === 'ERROR').length;
  const latency = median(own.map((s) => s.latencyMs).filter((v) => v >= 0));
  const problems = problemsOf(own);
  const pillState: ServiceStateValue = failing && worst ? worst : unread ? 'ERROR' : 'OPERATIONAL';
  const pillColor = STATE_META[pillState].color;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <img
          src={`${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`}
          alt=""
          width={36}
          height={25}
          className="mt-0.5 h-[25px] w-9 shrink-0 rounded-[4px] object-cover"
          style={{ boxShadow: '0 0 0 1px var(--border)' }}
        />
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold leading-snug">{name}</h3>
          <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
            {uf}
            {latency !== null && ` · tempo de acesso ${Math.round(latency)} ms`}
          </p>
        </div>
        {!loading && worst && (
          <span
            className="shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold"
            style={{
              background: `color-mix(in srgb, ${pillColor} 14%, transparent)`,
              color: stateTextColor(pillColor),
            }}
          >
            {failing ? `${failing} com problema` : unread ? `${unread} sem leitura` : 'Tudo no ar'}
          </span>
        )}
      </div>

      <ul className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[13px]">
        {documents.map((document) => {
          const s = loading ? undefined : own.find((x) => x.document === document);
          const meta = s ? STATE_META[s.state] : null;
          return (
            <li
              key={document}
              className="flex items-center gap-2 whitespace-nowrap"
              style={{ color: meta ? 'var(--text)' : 'var(--text-dim)' }}
            >
              <span
                className="color-mark inline-block h-2 w-2 shrink-0 rounded-full"
                style={
                  meta
                    ? { background: meta.color }
                    : { boxShadow: 'inset 0 0 0 1.5px var(--border)' }
                }
                aria-hidden="true"
              />
              <span className="font-semibold">{DOC_LABEL[document] ?? document}</span>
              {!loading && !meta && <span className="text-[11px]">sem leitura</span>}
            </li>
          );
        })}
      </ul>

      {!loading && problems && (
        <p
          className="rounded-lg px-2.5 py-1.5 text-xs font-medium"
          style={{
            background: `color-mix(in srgb, ${pillColor} 10%, transparent)`,
            color: stateTextColor(pillColor),
          }}
        >
          {problems}
        </p>
      )}
      <p className="text-[11px]" style={{ color: 'var(--text-dim)' }}>
        {loading ? 'Lendo o status ao vivo…' : 'Clique no estado para abrir a página dele.'}
      </p>
    </div>
  );
}
