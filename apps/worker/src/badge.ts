import { DocumentType } from '@monitor-sefaz/catalog';
import type {
  KvRoundText,
  NfseFileDTO,
  NfseStatus,
  ServiceStateValue,
} from '@monitor-sefaz/contracts';
import { STALE_AFTER_MS } from '@monitor-sefaz/mcp';
import { safeDecode } from './decode.js';
import { findDocument, findUf } from './serviceFilter.js';

/**
 * Selo SVG do status, servido pelo próprio Worker com a rodada do KV:
 *
 *   GET /api/v1/badge/MT.svg       pior estado entre os documentos da UF
 *   GET /api/v1/badge/NFe/MT.svg   um documento de uma UF
 *   GET /api/v1/badge/nfse.svg     a NFS-e Nacional (`nfse.json` do site)
 *
 * É a versão ao vivo dos JSONs `badges/*.json` do site (formato endpoint do
 * shields.io): não depende do shields.io e segue a rodada que a coleta grava a
 * cada 5 minutos. O desenho imita o estilo "flat" dos selos do shields.io, para
 * ficar bem ao lado deles num README.
 */

/**
 * Quanto o selo fica guardado no navegador e nos proxies de imagem (o do
 * GitHub, por exemplo). A coleta grava uma rodada a cada 5 minutos: guardar
 * menos que isso só gastaria requisições do plano Free.
 */
export const BADGE_MAX_AGE_SECONDS = 300;

interface BadgeLook {
  readonly message: string;
  readonly color: string;
}

/** O que o selo mostra: o estado do serviço, ou que a leitura está velha demais para dizê-lo. */
export type BadgeState = ServiceStateValue | 'STALE' | 'SLOW';

/** Os mesmos textos dos selos do site (`apps/web/src/lib/badges.ts`). */
const LOOK: Record<BadgeState, BadgeLook> = {
  OPERATIONAL: { message: 'no ar', color: '#4c1' },
  CONTINGENCY: { message: 'em contingência', color: '#fe7d37' },
  SLOWDOWN: { message: 'instável', color: '#dfb317' },
  SLOW: { message: 'lenta', color: '#dfb317' },
  DOWN: { message: 'fora do ar', color: '#e05d44' },
  ERROR: { message: 'sem dados', color: '#9f9f9f' },
  STALE: { message: 'desatualizado', color: '#9f9f9f' },
};

/** Ordem de gravidade para escolher o pior estado da UF. */
const SEVERITY: Record<ServiceStateValue, number> = {
  OPERATIONAL: 0,
  ERROR: 1,
  SLOWDOWN: 2,
  CONTINGENCY: 3,
  DOWN: 4,
};

/** Sigla de exibição de cada documento, com hífen como o público espera. */
const DOC_LABEL: Record<DocumentType, string> = {
  [DocumentType.NFe]: 'NF-e',
  [DocumentType.NFCe]: 'NFC-e',
  [DocumentType.CTe]: 'CT-e',
  [DocumentType.MDFe]: 'MDF-e',
  [DocumentType.DCe]: 'DC-e',
  [DocumentType.BPe]: 'BP-e',
  [DocumentType.NFCom]: 'NFCom',
  [DocumentType.NF3e]: 'NF3e',
};

/** O pedaço de cada serviço do snapshot que o selo usa. */
interface BadgeService {
  readonly document: string;
  readonly uf: string;
  readonly state: ServiceStateValue;
}

/** Pedido de selo já validado. `document` ausente = a UF inteira. */
export interface BadgeRequest {
  readonly uf: string;
  readonly document?: DocumentType;
}

/**
 * Lê o caminho do selo. Aceita `badge/MT.svg` e `badge/NFe/MT.svg`, com UF e
 * documento em qualquer caixa e o documento também com hífen (`nf-e`). Caminho
 * que não é de selo → `null`; UF ou documento desconhecido → mensagem de erro.
 */
export function parseBadgePath(pathname: string): BadgeRequest | string | null {
  const match = /\/badge\/(?:([^/]+)\/)?([^/]+)\.svg$/i.exec(pathname);
  if (!match) return null;
  const askedUf = safeDecode(match[2]!) ?? match[2]!;
  const uf = findUf(askedUf);
  if (!uf) return `UF desconhecida: ${askedUf.toUpperCase()}`;
  if (match[1] === undefined) return { uf };
  const document = findDocument(safeDecode(match[1]) ?? match[1]);
  if (!document) return `documento desconhecido: ${match[1]}`;
  return { uf, document };
}

/** O snapshot da rodada; ilegível → `null`, e o selo sai "sem dados". */
function parseSnapshot(text: string): { generatedAt?: unknown; services?: unknown } | null {
  try {
    return JSON.parse(text) as { generatedAt?: unknown; services?: unknown } | null;
  } catch {
    return null;
  }
}

/** O que o selo usa da rodada. `at`: hora dela em ms, `NaN` se não der para ler. */
interface BadgeRound {
  readonly at: number;
  readonly services: readonly BadgeService[];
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

/**
 * Rótulo e estado do selo pedido. Sem leitura para o pedido → "sem dados". Rodada com
 * mais de 20 minutos, ou sem hora legível → "desatualizado", o mesmo limite da CLI e
 * do MCP: com a coleta parada, o último estado não diz como a SEFAZ está agora.
 */
export function badgeFor(
  request: BadgeRequest,
  round: KvRoundText | null,
  now: number = Date.now()
): { label: string; state: BadgeState } {
  const label = request.document
    ? `SEFAZ-${request.uf} ${DOC_LABEL[request.document]}`
    : `SEFAZ-${request.uf}`;
  if (!round) return { label, state: 'ERROR' };
  const { at, services } = readBadgeRound(round);
  const scope = services.filter(
    (s) => s.uf === request.uf && (!request.document || s.document === request.document)
  );
  const known = scope.filter((s) => s.state !== 'ERROR');
  if (known.length === 0) return { label, state: 'ERROR' };
  if (!(now - at <= STALE_AFTER_MS)) return { label, state: 'STALE' };
  const state = known.reduce(
    (worst, s) => (SEVERITY[s.state] > SEVERITY[worst] ? s.state : worst),
    'OPERATIONAL' as ServiceStateValue
  );
  return { label, state };
}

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
export function nfseBadgeFor(
  text: string | null,
  now: number = Date.now()
): { label: string; state: BadgeState } {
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
  if (!(now - Date.parse(file.measuredAt) <= STALE_AFTER_MS)) return { label, state: 'STALE' };
  return { label, state: NFSE_STATE[worst ?? 'online'] };
}

/**
 * Largura aproximada do texto em Verdana 11px, a fonte dos selos do
 * shields.io. O `textLength` do SVG ajusta o desenho a essa largura, então um
 * erro pequeno aqui só aperta ou folga as letras.
 */
export function textWidth(text: string): number {
  let width = 0;
  for (const ch of text.normalize('NFD').replace(/[̀-ͯ]/g, '')) {
    if (ch === ' ') width += 3.9;
    else if ('il.,:;|!'.includes(ch)) width += 3.1;
    else if ('fjrt-()'.includes(ch)) width += 4.4;
    else if ('mwMW'.includes(ch)) width += 10.5;
    else if (/[A-Z]/.test(ch)) width += 7.5;
    else if (/[0-9]/.test(ch)) width += 7;
    else width += 6.6;
  }
  return Math.round(width * 10) / 10;
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** O SVG no estilo "flat" do shields.io: rótulo cinza à esquerda, estado colorido à direita. */
export function renderBadgeSvg(label: string, state: BadgeState): string {
  const { message, color } = LOOK[state];
  const pad = 10;
  const lw = Math.round(textWidth(label) + pad);
  const mw = Math.round(textWidth(message) + pad);
  const total = lw + mw;
  const title = escapeXml(`${label}: ${message}`);
  const l = escapeXml(label);
  const m = escapeXml(message);
  // Coordenadas do texto em décimos (scale .1), como o shields.io, para
  // posicionar com precisão sem casas decimais.
  const lx = lw * 5;
  const mx = lw * 10 + mw * 5;
  const lt = (lw - pad) * 10;
  const mt = (mw - pad) * 10;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${title}">` +
    `<title>${title}</title>` +
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
    `<clipPath id="r"><rect width="${total}" height="20" rx="3" fill="#fff"/></clipPath>` +
    `<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${mw}" height="20" fill="${color}"/><rect width="${total}" height="20" fill="url(#s)"/></g>` +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="110">` +
    `<text aria-hidden="true" x="${lx}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${lt}">${l}</text>` +
    `<text x="${lx}" y="140" transform="scale(.1)" textLength="${lt}">${l}</text>` +
    `<text aria-hidden="true" x="${mx}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${mt}">${m}</text>` +
    `<text x="${mx}" y="140" transform="scale(.1)" textLength="${mt}">${m}</text>` +
    `</g></svg>`
  );
}
