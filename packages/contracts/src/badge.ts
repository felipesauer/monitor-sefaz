import { DocumentType } from '@monitor-sefaz/catalog';
import { SEVERITY } from './incident-round.js';
import type { ServiceStateValue } from './schemas.js';
import { findDocument, findUf } from './service-filter.js';

/**
 * O selo SVG do status ("SEFAZ-MT | no ar"), com as mesmas regras e o mesmo desenho no Worker
 * e no self-host:
 *
 *   GET /api/v1/badge/MT.svg       pior estado entre os documentos da UF
 *   GET /api/v1/badge/NFe/MT.svg   um documento de uma UF
 *
 * O desenho imita o estilo "flat" dos selos do shields.io, para ficar bem ao lado deles num
 * README.
 */

/**
 * Quanto o selo fica guardado no navegador e nos proxies de imagem (o do
 * GitHub, por exemplo). A coleta grava uma rodada a cada 5 minutos: guardar
 * menos que isso só gastaria requisições do plano Free.
 */
export const BADGE_MAX_AGE_SECONDS = 300;

/** Leitura mais velha que isto sai "desatualizado": o mesmo limite do CLI e do MCP. */
const BADGE_STALE_AFTER_MS = 20 * 60_000;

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
export interface BadgeService {
  readonly document: string;
  readonly uf: string;
  readonly state: ServiceStateValue;
}

/** O que o selo usa da rodada. `at`: hora dela em ms, `NaN` se não der para ler. */
export interface BadgeRound {
  readonly at: number;
  readonly services: readonly BadgeService[];
}

/** Pedido de selo já validado. `document` ausente = a UF inteira. */
export interface BadgeRequest {
  readonly uf: string;
  readonly document?: DocumentType;
}

/** Escape quebrado (`%E0%A4%A`) fica como veio, e a UF ou o documento sai como desconhecido. */
function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Lê o caminho do selo. Aceita `badge/MT.svg` e `badge/NFe/MT.svg`, com UF e
 * documento em qualquer caixa e o documento também com hífen (`nf-e`). Caminho
 * que não é de selo → `null`; UF ou documento desconhecido → mensagem de erro.
 */
export function parseBadgePath(pathname: string): BadgeRequest | string | null {
  const match = /\/badge\/(?:([^/]+)\/)?([^/]+)\.svg$/i.exec(pathname);
  if (!match) return null;
  const askedUf = decoded(match[2]!);
  const uf = findUf(askedUf);
  if (!uf) return `UF desconhecida: ${askedUf.toUpperCase()}`;
  if (match[1] === undefined) return { uf };
  const document = findDocument(decoded(match[1]));
  if (!document) return `documento desconhecido: ${match[1]}`;
  return { uf, document };
}

/** Rótulo e estado de um selo. */
export interface Badge {
  readonly label: string;
  readonly state: BadgeState;
}

/** A leitura é velha demais, ou veio sem hora legível, para dizer como o serviço está agora? */
export const isBadgeStale = (at: number, now: number): boolean =>
  !(now - at <= BADGE_STALE_AFTER_MS);

/**
 * O selo pedido, com a rodada já lida. Sem leitura para o pedido → "sem dados". Rodada com mais
 * de 20 minutos, ou sem hora legível → "desatualizado": com a coleta parada, o último estado não
 * diz como a SEFAZ está agora.
 */
export function badgeOf(
  request: BadgeRequest,
  round: BadgeRound | null,
  now: number = Date.now()
): Badge {
  const label = request.document
    ? `SEFAZ-${request.uf} ${DOC_LABEL[request.document]}`
    : `SEFAZ-${request.uf}`;
  const known = (round?.services ?? []).filter(
    (s) =>
      s.uf === request.uf &&
      (!request.document || s.document === request.document) &&
      s.state !== 'ERROR'
  );
  if (!round || known.length === 0) return { label, state: 'ERROR' };
  if (isBadgeStale(round.at, now)) return { label, state: 'STALE' };
  const state = known.reduce(
    (worst, s) => (SEVERITY[s.state] > SEVERITY[worst] ? s.state : worst),
    'OPERATIONAL' as ServiceStateValue
  );
  return { label, state };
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
