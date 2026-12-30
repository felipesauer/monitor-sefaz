import {
  badgeOf,
  isBadgeStale,
  SEVERITY,
  type Badge,
  type BadgeRequest,
  type BadgeRound,
  type BadgeService,
  type BadgeState,
  type KvRoundText,
  type NfseFileDTO,
  type NfseStatus,
} from '@monitor-sefaz/contracts';

export {
  BADGE_MAX_AGE_SECONDS,
  parseBadgePath,
  renderBadgeSvg,
  textWidth,
  type BadgeRequest,
  type BadgeState,
} from '@monitor-sefaz/contracts';

/**
 * O selo SVG do status, servido pelo próprio Worker com a rodada do KV. O desenho e as regras
 * são do `@monitor-sefaz/contracts`, os mesmos do self-host; aqui ficam a leitura da rodada e o
 * selo da NFS-e Nacional (`/api/v1/badge/nfse.svg`, com o `nfse.json` do site).
 *
 * É a versão ao vivo dos JSONs `badges/*.json` do site (formato endpoint do shields.io): não
 * depende do shields.io e segue a rodada que a coleta grava a cada 5 minutos.
 */

/** O snapshot da rodada; ilegível → `null`, e o selo sai "sem dados". */
function parseSnapshot(text: string): { generatedAt?: unknown; services?: unknown } | null {
  try {
    return JSON.parse(text) as { generatedAt?: unknown; services?: unknown } | null;
  } catch {
    return null;
  }
}

/** A rodada já lida, uma vez por rodada (o parse é o custo). */
const roundCache = new WeakMap<KvRoundText, BadgeRound>();

function readBadgeRound(round: KvRoundText): BadgeRound {
  const cached = roundCache.get(round);
  if (cached) return cached;
  // Sem validação Zod: o snapshot vem da nossa própria coleta. Serviço com
  // estado estranho fica de fora em vez de derrubar o selo.
  const parsed = parseSnapshot(round.status);
  const list = Array.isArray(parsed?.services) ? parsed.services : [];
  const services = list.filter(
    (s): s is BadgeService =>
      !!s &&
      typeof (s as BadgeService).document === 'string' &&
      typeof (s as BadgeService).uf === 'string' &&
      (s as BadgeService).state in SEVERITY
  );
  const read = { at: Date.parse(String(parsed?.generatedAt)), services };
  roundCache.set(round, read);
  return read;
}

/** O selo pedido, com a rodada do KV; `null` quando não há nenhuma. */
export const badgeFor = (
  request: BadgeRequest,
  round: KvRoundText | null,
  now: number = Date.now()
): Badge => badgeOf(request, round && readBadgeRound(round), now);

/** O caminho é o do selo da NFS-e Nacional (`badge/nfse.svg`, com ou sem hífen)? */
export const isNfseBadgePath = (pathname: string): boolean =>
  /\/badge\/nfs-?e\.svg$/i.test(pathname);

const NFSE_STATE: Record<NfseStatus, BadgeState> = {
  online: 'OPERATIONAL',
  slow: 'SLOW',
  offline: 'DOWN',
};

/**
 * O selo da NFS-e Nacional, com o pior estado entre as APIs de produção do `nfse.json`. Sem o
 * arquivo, ou com o que foi lido no ar mas uma API sem leitura, sai "sem dados".
 */
export function nfseBadgeFor(text: string | null, now: number = Date.now()): Badge {
  const label = 'NFS-e Nacional';
  // Sem validação Zod: o arquivo vem da nossa própria coleta.
  const file = text === null ? null : (JSON.parse(text) as NfseFileDTO);
  const production = (file?.services ?? []).filter((s) => s.environment === 'producao');
  const read = production.filter((s) => !s.unread);
  const worst = (['offline', 'slow'] as const).find((status) =>
    read.some((s) => s.status === status)
  );
  const allRead = read.length > 0 && read.length === production.length;
  if (!file || (!worst && !allRead)) return { label, state: 'ERROR' };
  if (isBadgeStale(Date.parse(file.measuredAt), now)) return { label, state: 'STALE' };
  return { label, state: NFSE_STATE[worst ?? 'online'] };
}
