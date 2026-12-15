interface SparklineProps {
  /** Valores na ordem cronológica. Menos de 2 pontos não desenha nada. */
  values: number[];
  /** Cor do traço e do preenchimento (o gradiente é derivado dela). */
  color: string;
  /** Id único do gradiente no documento. */
  gradientId: string;
}

/** Proporção interna do viewBox. O SVG é escalado pelo container via CSS. */
const W = 100;
const H = 32;

/**
 * Pontos que cabem na linha: o card tem ~60 px, e mais que isto só pesa no HTML
 * e na renderização sem mudar o desenho.
 */
export const MAX_POINTS = 48;

/**
 * Reduz a série a até `max` pontos, em grupos consecutivos do mesmo tamanho,
 * ficando com o maior valor de cada grupo: um pico de latência continua visível.
 */
export function reduceValues(values: readonly number[], max = MAX_POINTS): number[] {
  if (values.length <= max) return [...values];
  const out: number[] = [];
  for (let i = 0; i < max; i++) {
    const from = Math.floor((i * values.length) / max);
    const to = Math.floor(((i + 1) * values.length) / max);
    let peak = values[from]!;
    for (let j = from + 1; j < to; j++) peak = Math.max(peak, values[j]!);
    out.push(peak);
  }
  return out;
}

/** Uma casa decimal, sem o ".0" (o viewBox tem 100 × 32). */
const fmt = (n: number): string => String(Math.round(n * 10) / 10);

/** Caminho da linha e do preenchimento, normalizados no viewBox. */
function buildPaths(raw: number[]): { line: string; area: string } {
  const values = reduceValues(raw);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // Série constante (comum: latência estável) desenharia uma reta no topo ou
  // no fundo. Centralizar deixa o traço no meio, que é o que se espera ver.
  const span = max - min || 1;
  const flat = max === min;

  const points = values.map((v, i) => {
    const x = (i / (values.length - 1)) * W;
    const y = flat ? H / 2 : H - ((v - min) / span) * H;
    return [fmt(x), fmt(y)] as const;
  });
  // No meio de um trecho reto (mesma altura antes e depois), o ponto não muda o
  // desenho: fica de fora.
  const kept = points.filter(
    ([, y], i) =>
      i === 0 || i === points.length - 1 || y !== points[i - 1]![1] || y !== points[i + 1]![1]
  );

  const line = kept.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x} ${y}`).join(' ');
  const area = `${line} L${W} ${H} L0 ${H} Z`;
  return { line, area };
}

/**
 * Sparkline em SVG puro.
 *
 * Antes isto era um `AreaChart` do Recharts. Renderizado nos 135 cards, aquilo
 * custava caro duas vezes: o Recharts respondia por 522 KB dos 752 KB do bundle
 * (151 KB dos 223 KB comprimidos) e cada card montava um `ResponsiveContainer`
 * com seu próprio `ResizeObserver`. Para uma linha de ~60 px, um `<path>` faz o
 * mesmo trabalho. O gráfico do painel de detalhe (`LatencyChart`) seguiu o mesmo
 * caminho depois, e o Recharts saiu do projeto.
 */
export function Sparkline({ values, color, gradientId }: SparklineProps) {
  if (values.length < 2) return null;
  const { line, area } = buildPaths(values);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="none"
      className="h-full w-full"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.35} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        // O viewBox é esticado horizontalmente (preserveAspectRatio="none");
        // sem isto o traço ficaria com espessura distorcida.
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
