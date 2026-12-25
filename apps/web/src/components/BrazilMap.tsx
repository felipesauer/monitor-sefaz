import { type CSSProperties, memo, useLayoutEffect, useRef, useState } from 'react';
import type { DocumentType, UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue, ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { MapDetail, problemsOf } from './MapDetail.js';
import { DocFilterGroup, type DocumentFilter } from './DocFilter.js';
import { needsAttention, STATE_META, STATE_PHRASE, STATE_SEVERITY } from './serviceState.js';
import { DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { INCIDENTS, pageHref } from '../lib/pages.js';
import { BR_PATHS, BR_VIEWBOX } from '../lib/brazilGeo.js';
import { useHydrated } from '../hooks/useHydrated.js';
import { SkeletonLines } from './Skeleton.js';

interface BrazilMapProps {
  /** Estado agregado (pior) de cada UF. */
  ufStates: { uf: string; state: ServiceStateValue }[];
  /** O filtro de documento, no cabeçalho do mapa. */
  docFilter: DocumentFilter;
  onDocFilter: (value: DocumentFilter) => void;
  /** Serviços para o detalhe ao lado do mapa (já no filtro de documento). */
  services?: ServiceStatusDTO[];
  documents?: readonly DocumentType[];
  loading?: boolean;
}

/** Tamanhos em unidades de viewBox (validados p/ legibilidade até ~360px de largura). */
const FONT_INTERNAL = 14;
const FONT_EXTERNAL = 12;
const DOT_R = 3.2;
const DOT_R_EXT = 3;
const HALO_W = 3; // espessura do halo (não-escalante)

/** Rótulo no centróide do estado (cabe dentro do polígono). tx,ty já incluem o recuo da bolinha. */
const INTERNAL: Record<string, { tx: number; ty: number }> = {
  AC: { tx: 58.1, ty: 241.7 },
  AM: { tx: 141, ty: 160.2 },
  AP: { tx: 324.8, ty: 70.8 },
  BA: { tx: 472.4, ty: 291.9 },
  CE: { tx: 502.8, ty: 174.6 },
  GO: { tx: 358.4, ty: 348.6 },
  MA: { tx: 421.1, ty: 174.2 },
  MG: { tx: 429.8, ty: 387 },
  MS: { tx: 283.1, ty: 416.7 },
  MT: { tx: 267.7, ty: 299.5 },
  PA: { tx: 308.8, ty: 156.9 },
  PI: { tx: 454.4, ty: 211.1 },
  PR: { tx: 329.7, ty: 485.2 },
  RO: { tx: 167.8, ty: 267.1 },
  RR: { tx: 188.6, ty: 60.6 },
  RS: { tx: 305.1, ty: 565.8 },
  SC: { tx: 345.9, ty: 526.6 },
  SP: { tx: 371.3, ty: 447.5 },
  TO: { tx: 377.1, ty: 255 },
};

/**
 * Estados pequenos/aglomerados: rótulo puxado p/ fora com leader line em cotovelo.
 * `anchor` = ponto no estado; `elbow` = dobra; `label` = posição do texto (right-aligned).
 * Coordenadas validadas contra colisão e contra os limites da viewBox (0..620 / 0..640).
 */
const EXTERNAL: Record<
  string,
  { anchor: [number, number]; elbow: [number, number]; label: [number, number] }
> = {
  RN: { anchor: [548.2, 186.5], elbow: [582, 186.5], label: [616, 185] },
  PB: { anchor: [545.9, 206.8], elbow: [582, 206.8], label: [616, 205] },
  PE: { anchor: [529.1, 226], elbow: [582, 226], label: [616, 225] },
  AL: { anchor: [549, 244.9], elbow: [582, 244.9], label: [616, 245] },
  SE: { anchor: [537.1, 261.9], elbow: [582, 261.9], label: [616, 265] },
  ES: { anchor: [490.6, 404.7], elbow: [548, 404.7], label: [576, 404.7] },
  RJ: { anchor: [461.9, 446.3], elbow: [516, 468], label: [552, 468] },
  // DF é interior (cercado por GO) e minúsculo: âncora no próprio DF e rótulo
  // puxado p/ a margem direita (vão livre acima de BA), p/ não parecer rotular GO.
  DF: { anchor: [388, 344.5], elbow: [520, 330], label: [576, 330] },
};

/** Onde o cartão do estado encosta: o centro do rótulo, em % do mapa; em cima ou embaixo. */
function anchorOf(uf: string): { x: number; y: number; above: boolean } | null {
  const [w, h] = BR_VIEWBOX.split(' ').slice(2).map(Number) as [number, number];
  const internal = INTERNAL[uf];
  const point = internal ? [internal.tx, internal.ty] : EXTERNAL[uf]?.anchor;
  if (!point) return null;
  const x = (point[0]! / w) * 100;
  const y = (point[1]! / h) * 100;
  // Da metade para baixo, o cartão abre para cima, para não sair do mapa.
  return { x, y, above: y > 50 };
}

/**
 * Posição do cartão (em px) dentro do mapa de largura `W` e altura `H`: centrado
 * no estado, abre embaixo ou em cima de onde couber, e nunca sai do quadro.
 */
export function placeCard(
  at: { x: number; y: number; above: boolean },
  W: number,
  H: number,
  w: number,
  h: number
): { left: number; top: number } {
  const GAP = 14;
  const x = (at.x / 100) * W;
  const y = (at.y / 100) * H;
  const left = Math.min(Math.max(x - w / 2, 0), Math.max(W - w, 0));
  const below = y + GAP;
  const above = y - GAP - h;
  let top = at.above ? above : below;
  if (top + h > H) top = above;
  if (top < 0) top = below;
  top = Math.min(Math.max(top, 0), Math.max(H - h, 0));
  return { left: Math.round(left), top: Math.round(top) };
}

/** Estilo do glyph da sigla: branco com halo escuro não-escalante, legível sobre os 5 status. */
const LABEL_STYLE = {
  fill: 'var(--text)',
  stroke: 'var(--surface)',
  strokeWidth: HALO_W,
  paintOrder: 'stroke' as const,
  strokeLinejoin: 'round' as const,
  vectorEffect: 'non-scaling-stroke' as const,
  fontWeight: 700,
  letterSpacing: '0.3',
  pointerEvents: 'none' as const,
} satisfies CSSProperties;

/**
 * Mapa geográfico do Brasil (SVG real dos 27 estados), colorido pelo pior
 * status de cada UF; cada estado é um link para a página dele. Cada estado mostra um badge =
 * sigla + bolinha de status; os estados pequenos do Sudeste/Nordeste usam
 * leader lines para o rótulo ficar legível fora do polígono. Os paths vêm de
 * um GeoJSON de domínio público, simplificado para o tamanho do bundle.
 */
function BrazilMapImpl({
  ufStates,
  docFilter,
  onDocFilter,
  services = [],
  documents = [],
  loading = false,
}: BrazilMapProps) {
  // O estado sob o mouse ou o foco. `shown` separado do estado: o cartão some
  // com um fade e só então sai da tela, sem pular para outro conteúdo.
  const [focus, setFocus] = useState<{ uf: string; shown: boolean } | null>(null);
  const hovered = focus?.shown ? focus.uf : null;
  const show = (uf: string) => setFocus({ uf, shown: true });
  const hide = () => setFocus((f) => (f ? { ...f, shown: false } : f));
  // Os paths somam ~275 KB e o mapa só funciona com JS: o HTML pré-renderizado
  // leva só o <svg> vazio, que já reserva o espaço (sem salto de layout).
  const paths: Record<string, string> = useHydrated() ? BR_PATHS : {};
  const stateByUf = new Map(ufStates.map((u) => [u.uf, u.state]));

  const colorOf = (uf: string): string => {
    const state = stateByUf.get(uf);
    return state ? STATE_META[state].color : 'var(--err)';
  };
  // O nome do link diz o que o cartão mostra: quem usa leitor de tela não perde nada.
  const labelOf = (uf: string): string => {
    const name = UF_NAME[uf] ?? uf;
    if (!stateByUf.get(uf)) return `${name}, sem dados`;
    const own = services.filter((s) => s.uf === uf);
    const problems = problemsOf(own);
    if (problems) return `${name}: ${problems}`;
    return own.some((s) => s.state === 'ERROR')
      ? `${name}, com documento sem leitura`
      : `${name}, tudo no ar`;
  };
  const anchor = focus ? anchorOf(focus.uf) : null;

  // Onde o cartão fica, medido no próprio mapa: perto do estado e sempre dentro
  // do quadro do mapa, em qualquer largura (o mapa encolhe, o cartão não).
  const boxRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const focusUf = focus?.uf;
  useLayoutEffect(() => {
    const box = boxRef.current;
    const card = cardRef.current;
    const at = focusUf ? anchorOf(focusUf) : null;
    if (!box || !card || !at) return;
    setPos(placeCard(at, box.clientWidth, box.clientHeight, card.offsetWidth, card.offsetHeight));
  }, [focusUf]);

  return (
    <section
      className="flex min-w-0 flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
      aria-labelledby="mapa-title"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div className="min-w-0 flex-[1_1_240px]">
          <h2 id="mapa-title" className="font-display text-xl font-semibold">
            Mapa por estado
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-dim)' }}>
            A cor é o pior estado entre os documentos de cada UF. Clique num estado para abrir a
            página dele.
          </p>
        </div>
        <DocFilterGroup value={docFilter} onChange={onDocFilter} />
      </div>
      {/* A legenda só fica ao lado quando sobra espaço; senão vai para baixo e o
          mapa usa a largura toda do quadro. */}
      <div className="@container">
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 @min-[600px]:grid-cols-[minmax(0,1fr)_200px]">
          <div ref={boxRef} className="relative mx-auto w-full max-w-[460px]">
            <svg
              viewBox={BR_VIEWBOX}
              className="block h-auto w-full"
              role="group"
              aria-label="Mapa de disponibilidade por estado"
              onMouseLeave={hide}
            >
              {/* Camada 1: um link por estado, para a página dele. */}
              {Object.entries(paths).map(([uf, d]) => {
                const color = colorOf(uf);
                return (
                  <a
                    key={uf}
                    href={pageHref({ kind: 'uf', uf: uf as UF })}
                    aria-label={labelOf(uf)}
                    className="outline-none"
                    onMouseEnter={() => show(uf)}
                    onFocus={() => show(uf)}
                    onBlur={hide}
                  >
                    <path
                      d={d}
                      className="cursor-pointer transition-[fill,stroke] duration-200 ease-out motion-reduce:transition-none"
                      style={{
                        // Em foco, o estado acende e os outros recuam um pouco.
                        fill: `color-mix(in srgb, ${color} ${hovered === uf ? '85%' : hovered ? '28%' : '45%'}, transparent)`,
                        stroke: hovered === uf ? 'var(--text)' : 'var(--surface)',
                        strokeWidth: hovered === uf ? 1.6 : 0.8,
                      }}
                    />
                  </a>
                );
              })}

              {/* Camada 2: leader lines dos estados pequenos (atrás dos badges). */}
              {Object.entries(EXTERNAL).map(([uf, g]) => {
                if (!paths[uf]) return null;
                const pts = `${g.anchor[0]},${g.anchor[1]} ${g.elbow[0]},${g.elbow[1]} ${g.label[0]},${g.label[1]}`;
                return (
                  <polyline
                    key={`lead-${uf}`}
                    points={pts}
                    fill="none"
                    stroke="var(--text-dim)"
                    strokeWidth={0.6}
                    style={{ vectorEffect: 'non-scaling-stroke', pointerEvents: 'none' }}
                  />
                );
              })}

              {/* Camada 3: badges internos (sigla + bolinha no centróide). */}
              {Object.entries(INTERNAL).map(([uf, p]) => {
                if (!paths[uf]) return null;
                return (
                  <g key={`in-${uf}`} style={{ pointerEvents: 'none' }} aria-hidden="true">
                    <circle
                      cx={p.tx - 9}
                      cy={p.ty}
                      r={DOT_R}
                      fill={colorOf(uf)}
                      stroke="var(--surface)"
                      strokeWidth={1.3}
                      style={{ vectorEffect: 'non-scaling-stroke' }}
                    />
                    <text
                      x={p.tx - 3}
                      y={p.ty}
                      textAnchor="start"
                      dominantBaseline="central"
                      fontSize={FONT_INTERNAL}
                      style={LABEL_STYLE}
                    >
                      {uf}
                    </text>
                  </g>
                );
              })}

              {/* Camada 4: badges externos (bolinha + sigla, alinhados à direita do rótulo). */}
              {Object.entries(EXTERNAL).map(([uf, g]) => {
                if (!paths[uf]) return null;
                const [lx, ly] = g.label;
                // texto right-aligned em lx; bolinha à esquerda do texto (recuo p/ caber a sigla de 2 letras).
                const dotCx = lx - 19;
                return (
                  <g key={`out-${uf}`} style={{ pointerEvents: 'none' }} aria-hidden="true">
                    <circle
                      cx={dotCx}
                      cy={ly}
                      r={DOT_R_EXT}
                      fill={colorOf(uf)}
                      stroke="var(--surface)"
                      strokeWidth={1.3}
                      style={{ vectorEffect: 'non-scaling-stroke' }}
                    />
                    <text
                      x={lx}
                      y={ly}
                      textAnchor="end"
                      dominantBaseline="central"
                      fontSize={FONT_EXTERNAL}
                      style={LABEL_STYLE}
                    >
                      {uf}
                    </text>
                  </g>
                );
              })}
            </svg>
            {focus && anchor && (
              // O cartão flutua sobre o mapa, perto do estado, sem empurrar nada da
              // página. Desliza de um estado ao outro e some com um fade.
              <div
                aria-hidden="true"
                data-testid="map-card"
                data-shown={focus.shown}
                ref={cardRef}
                className="pointer-events-none absolute z-10 w-[272px] max-w-full transition-[left,top] duration-200 ease-out motion-reduce:transition-none"
                // Antes da primeira medida fica invisível e sem posição, para não
                // deslizar do canto ao aparecer.
                style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
              >
                <div
                  className="rounded-xl border p-3.5 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none"
                  style={{
                    background: 'var(--surface)',
                    boxShadow: 'var(--shadow-lift)',
                    opacity: focus.shown ? 1 : 0,
                    transform: focus.shown ? 'none' : 'translateY(4px) scale(0.98)',
                  }}
                >
                  <MapDetail
                    uf={focus.uf as UF}
                    services={services}
                    documents={documents}
                    loading={loading}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 text-sm @min-[420px]:grid-cols-2 @min-[600px]:grid-cols-1">
            <MapLegend />
            <AttentionNow services={services} loading={loading} />
          </div>
        </div>
      </div>
    </section>
  );
}

const LEGEND: { state: ServiceStateValue; label: string }[] = [
  { state: 'OPERATIONAL', label: 'Operacional' },
  { state: 'SLOWDOWN', label: 'Lento ou instável' },
  { state: 'DOWN', label: 'Fora do ar' },
  { state: 'CONTINGENCY', label: 'Em contingência' },
  { state: 'ERROR', label: 'Sem dados' },
];

/** A legenda das cores do mapa, numa caixa ao lado dele. */
function MapLegend() {
  return (
    <div
      className="flex flex-col gap-2 rounded-xl p-3.5"
      style={{ background: 'var(--surface-2)' }}
    >
      <h3 className="font-semibold">Legenda</h3>
      <ul className="flex flex-col gap-1.5">
        {LEGEND.map(({ state, label }) => (
          <li key={state} className="flex items-center gap-2">
            <span
              className="color-mark h-3 w-3 shrink-0 rounded-[3px]"
              style={{ background: STATE_META[state].color }}
              aria-hidden="true"
            />
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * "Atenção agora": os estados com algum documento fora do normal, o pior
 * primeiro, cada um com link para a página dele. Sem problema, diz que está
 * tudo no ar.
 */
export function AttentionNow({
  services,
  loading,
}: {
  services: readonly ServiceStatusDTO[];
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="rounded-xl border p-3.5" style={{ borderColor: 'var(--border)' }}>
        <SkeletonLines lines={2} label="Carregando o status dos estados…" />
      </div>
    );
  }
  const byUf = new Map<string, ServiceStatusDTO[]>();
  for (const s of services) {
    if (!needsAttention(s.state)) continue;
    byUf.set(s.uf, [...(byUf.get(s.uf) ?? []), s]);
  }
  const worst = (list: ServiceStatusDTO[]) => Math.max(...list.map((s) => STATE_SEVERITY[s.state]));
  const ufs = [...byUf.entries()].sort(
    ([a, la], [b, lb]) => worst(lb) - worst(la) || a.localeCompare(b)
  );

  const unread = new Set(services.filter((s) => s.state === 'ERROR').map((s) => s.uf)).size;
  // Sem leitura (a fonte não respondeu, ou o status não carregou) não dá para dizer
  // que está tudo bem: o cartão perde o verde.
  const anyRead = services.some((s) => s.state !== 'ERROR');
  if (ufs.length === 0 && (unread > 0 || !anyRead)) {
    return (
      <div
        className="flex flex-col gap-1 rounded-xl border p-3.5"
        style={{ borderColor: 'var(--border)' }}
      >
        <h3 className="font-semibold">Atenção agora</h3>
        {anyRead && (
          <p style={{ color: 'var(--text-dim)' }}>Nenhum estado com problema neste momento.</p>
        )}
        <p style={{ color: 'var(--text-dim)' }}>
          {anyRead
            ? `${unread} ${unread === 1 ? 'estado tem' : 'estados têm'} documento sem leitura.`
            : 'Nenhum estado com leitura agora.'}
        </p>
      </div>
    );
  }

  if (ufs.length === 0) {
    return (
      <div
        className="flex flex-col gap-1 rounded-xl border p-3.5"
        style={{
          borderColor: 'color-mix(in srgb, var(--ok) 35%, transparent)',
          background: 'color-mix(in srgb, var(--ok) 7%, transparent)',
        }}
      >
        <h3 className="font-semibold">Atenção agora</h3>
        <p style={{ color: 'var(--text-dim)' }}>Nenhum estado com problema neste momento.</p>
      </div>
    );
  }

  const shown = ufs.slice(0, 4);
  return (
    <div
      className="flex flex-col gap-1.5 rounded-xl border p-3.5"
      style={{
        borderColor: 'color-mix(in srgb, var(--slow) 40%, transparent)',
        background: 'color-mix(in srgb, var(--slow) 8%, transparent)',
      }}
    >
      <h3 className="font-semibold">Atenção agora</h3>
      <ul className="flex flex-col gap-1" style={{ color: 'var(--text-dim)' }}>
        {shown.map(([uf, list]) => {
          const groups = new Map<ServiceStateValue, string[]>();
          for (const s of list) {
            groups.set(s.state, [
              ...(groups.get(s.state) ?? []),
              DOC_LABEL[s.document] ?? s.document,
            ]);
          }
          const parts = [...groups.entries()]
            .sort(([a], [b]) => STATE_SEVERITY[b] - STATE_SEVERITY[a])
            .map(([state, docs]) => `${docs.join(', ')} ${STATE_PHRASE[state]}`);
          return (
            <li key={uf}>
              <a
                className="font-semibold hover:underline"
                href={pageHref({ kind: 'uf', uf: uf as UF })}
                style={{ color: 'var(--link)' }}
              >
                {uf}
              </a>{' '}
              com {parts.join('; ')}.
            </li>
          );
        })}
      </ul>
      {ufs.length > shown.length && (
        <p style={{ color: 'var(--text-dim)' }}>E mais {ufs.length - shown.length} estados.</p>
      )}
      <a
        className="font-semibold hover:underline"
        href={pageHref(INCIDENTS)}
        style={{ color: 'var(--link)' }}
      >
        Ver ocorrências
      </a>
    </div>
  );
}

/** Memorizado: a home redesenha por filtro e por relógio, e este bloco só muda com os dados. */
export const BrazilMap = memo(BrazilMapImpl);
