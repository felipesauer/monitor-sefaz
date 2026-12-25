import { fetchSiteText, isStale } from './status.js';
import type { State } from './status.js';
import { header, paint } from './format.js';
import type { FormatOptions } from './format.js';

/** O estado de uma API da NFS-e, como o `nfse.json` o traz. */
export type NfseStatus = 'online' | 'slow' | 'offline';

/** O pedaço de uma API do `nfse.json` que o CLI usa. */
export interface NfseService {
  id: string;
  name: string;
  environment: 'producao' | 'producao-restrita';
  status: NfseStatus;
  /** A última rodada não leu esta API, por falha na rede da coleta: não é queda. */
  unread: boolean;
  detail: string | null;
}

export interface NfseSnapshot {
  measuredAt: string;
  services: NfseService[];
}

/** Rótulos dos estados, os mesmos da página da NFS-e. */
export const NFSE_STATUS_LABEL: Record<NfseStatus, string> = {
  online: 'No ar',
  slow: 'Lenta',
  offline: 'Fora do ar',
};

/** A cor de cada estado é a do estado equivalente da SEFAZ. */
const NFSE_COLOR: Record<NfseStatus, State> = {
  online: 'OPERATIONAL',
  slow: 'SLOWDOWN',
  offline: 'DOWN',
};

/** As APIs de produção que toda leitura traz: a que faltar ficou sem leitura. */
const PRODUCTION: Readonly<Record<string, string>> = {
  sefin: 'Sefin Nacional',
  adn: 'ADN (Ambiente de Dados Nacional)',
};

/** A pessoa pediu a NFS-e em `--doc`? Ela é nacional e não está no `status.json`. */
export function isNfse(input: string): boolean {
  return input.replace(/-/g, '').toLowerCase() === 'nfse';
}

/** Lê e valida o mínimo do `nfse.json` publicado. */
export async function fetchNfse(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs?: number
): Promise<NfseSnapshot> {
  return parseNfse(await fetchSiteText(siteUrl, 'data/nfse.json', fetchImpl, timeoutMs));
}

function parseNfse(text: string): NfseSnapshot {
  type Raw = { measuredAt?: unknown; services?: unknown };
  let body: Raw | null = null;
  try {
    body = JSON.parse(text) as Raw | null;
  } catch {
    // Não é JSON (uma página de login, por exemplo): cai no erro de formato.
  }
  if (!body || typeof body.measuredAt !== 'string' || !Array.isArray(body.services)) {
    throw new Error('o nfse.json veio num formato inesperado');
  }
  const services = (body.services as (Partial<NfseService> | null)[]).flatMap((s) => {
    if (!s || typeof s.id !== 'string' || typeof s.name !== 'string') return [];
    if (typeof s.status !== 'string' || !(s.status in NFSE_STATUS_LABEL)) return [];
    if (s.environment !== 'producao' && s.environment !== 'producao-restrita') return [];
    const { id, name, environment, status } = s;
    const detail = typeof s.detail === 'string' ? s.detail : null;
    return [{ id, name, environment, status, unread: s.unread === true, detail }];
  });
  return { measuredAt: body.measuredAt, services };
}

const productionOf = (snapshot: NfseSnapshot): NfseService[] =>
  snapshot.services.filter((s) => s.environment === 'producao');

/** Os nomes das APIs de produção que a última rodada não leu, ou que não vieram no arquivo. */
export function unreadNfse(snapshot: NfseSnapshot): string[] {
  const production = productionOf(snapshot);
  const missing = Object.keys(PRODUCTION).filter((id) => !production.some((s) => s.id === id));
  return [
    ...production.filter((s) => s.unread).map((s) => s.name),
    ...missing.map((id) => PRODUCTION[id] as string),
  ];
}

/** A leitura traz a produção toda, e toda no ar? O ambiente de testes não conta. */
export function isNfseUp(snapshot: NfseSnapshot): boolean {
  return (
    unreadNfse(snapshot).length === 0 && productionOf(snapshot).every((s) => s.status === 'online')
  );
}

/** O mesmo, e numa leitura recente. */
export function isNfseOk(snapshot: NfseSnapshot, now: number): boolean {
  return isNfseUp(snapshot) && !isStale(snapshot.measuredAt, now);
}

/** Uma linha por API de produção que mudou de estado, ou que deixou de ser lida. */
export function describeNfseChanges(before: NfseSnapshot, after: NfseSnapshot): string[] {
  const labels = (snapshot: NfseSnapshot) =>
    new Map([
      ...productionOf(snapshot).map((s) => [s.name, NFSE_STATUS_LABEL[s.status]] as const),
      ...unreadNfse(snapshot).map((name) => [name, 'Sem leitura'] as const),
    ]);
  const old = labels(before);
  return [...labels(after)].flatMap(([name, label]) => {
    const previous = old.get(name);
    if (previous === undefined || previous === label) return [];
    const detail = productionOf(after).find((s) => s.name === name && !s.unread)?.detail;
    const why = detail && label !== NFSE_STATUS_LABEL.online ? ` (${detail})` : '';
    return [`${name}: ${previous} → ${label}${why}`];
  });
}

/** Quadro da NFS-e Nacional: uma linha por API de produção. */
export function formatNfse(snapshot: NfseSnapshot, opts: FormatOptions): string {
  const lines = header('NFS-e Nacional', snapshot.measuredAt, opts);
  const read = productionOf(snapshot).filter((s) => !s.unread);
  const width = Math.max(0, ...read.map((s) => s.name.length));
  for (const s of read) {
    const color = NFSE_COLOR[s.status];
    const label = paint(NFSE_STATUS_LABEL[s.status], color, opts);
    const detail = s.status === 'online' || !s.detail ? '' : `  ${s.detail}`;
    lines.push(`  ${paint('●', color, opts)} ${s.name.padEnd(width)}  ${label}${detail}`);
  }
  const unread = unreadNfse(snapshot);
  if (unread.length > 0) lines.push(`  Sem leitura: ${unread.join(', ')}.`);
  return lines.join('\n');
}
