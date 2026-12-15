/**
 * Janela das medições de latência por host (ver latencyProbe.ts). O site mostra
 * a MEDIANA da última hora, não uma leitura solta: um pico de rede do runner
 * não vira o número do autorizador. O arquivo segue de uma coleta para a outra
 * no cache do Actions, como o history.json.
 */
export interface LatencySample {
  /** Quando a medição foi feita (ISO 8601). */
  t: string;
  ms: number;
}

export interface LatencyWindowFile {
  /**
   * Como as amostras foram medidas. Quando o método muda, as amostras antigas
   * deixam de ser comparáveis e a janela recomeça.
   */
  method: string;
  updatedAt: string;
  hosts: Record<string, LatencySample[]>;
}

/**
 * v3: só o handshake TLS, medido depois da coleta das fontes. Na v1 a sonda
 * rodava junto com a coleta e incluía as novas tentativas de conexão TCP, o
 * que inflava os números.
 */
export const LATENCY_METHOD = 'tls-handshake-v3';

/** Uma hora: com coleta a cada 5 min, cerca de 12 medições por host. */
export const LATENCY_WINDOW_MS = 60 * 60 * 1000;

export function emptyLatencyWindow(): LatencyWindowFile {
  return { method: LATENCY_METHOD, updatedAt: new Date(0).toISOString(), hosts: {} };
}

/** Lê o arquivo sem confiar nele: entradas fora do formato são descartadas. */
export function parseLatencyWindow(raw: unknown): LatencyWindowFile {
  if (!raw || typeof raw !== 'object') return emptyLatencyWindow();
  const { method, updatedAt, hosts } = raw as Partial<LatencyWindowFile>;
  if (
    method !== LATENCY_METHOD ||
    typeof updatedAt !== 'string' ||
    !hosts ||
    typeof hosts !== 'object'
  ) {
    return emptyLatencyWindow();
  }
  const clean: Record<string, LatencySample[]> = {};
  for (const [key, samples] of Object.entries(hosts)) {
    if (!Array.isArray(samples)) continue;
    const ok = samples.filter(
      (s): s is LatencySample =>
        !!s &&
        typeof s.t === 'string' &&
        typeof s.ms === 'number' &&
        Number.isFinite(s.ms) &&
        s.ms >= 0
    );
    if (ok.length) clean[key] = ok;
  }
  return { method, updatedAt, hosts: clean };
}

/** Acrescenta as medições desta coleta e descarta o que saiu da janela. */
export function recordLatencies(
  file: LatencyWindowFile,
  measured: ReadonlyMap<string, number>,
  now: string,
  windowMs = LATENCY_WINDOW_MS
): LatencyWindowFile {
  const cutoff = Date.parse(now) - windowMs;
  const hosts: Record<string, LatencySample[]> = {};
  const keys = new Set([...Object.keys(file.hosts), ...measured.keys()]);
  for (const key of keys) {
    const prev = (file.hosts[key] ?? []).filter((s) => Date.parse(s.t) >= cutoff);
    const ms = measured.get(key);
    const next = ms === undefined ? prev : [...prev, { t: now, ms }];
    if (next.length) hosts[key] = next;
  }
  return { method: LATENCY_METHOD, updatedAt: now, hosts };
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Mediana da janela por host, em ms inteiros. Hosts sem medição ficam de fora. */
export function medianLatencies(file: LatencyWindowFile): Map<string, number> {
  const out = new Map<string, number>();
  for (const [key, samples] of Object.entries(file.hosts)) {
    if (samples.length) out.set(key, Math.round(median(samples.map((s) => s.ms))));
  }
  return out;
}
