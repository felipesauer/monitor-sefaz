import type { NfseFileDTO, ServiceStateValue, StatusSnapshotDTO } from '@monitor-sefaz/contracts';
import { ALL_UFS } from '@monitor-sefaz/catalog';
import { STATE_SEVERITY } from '../components/serviceState.js';
import { DOC_LABEL } from './labels.js';
import { isNfseStale, NFSE_STATE, worstNfseStatus } from './nfse.js';
import { isStale } from './time.js';

/**
 * Selo de status no formato "endpoint" do shields.io: o site publica um JSON
 * por UF e por serviço, e o selo é montado assim:
 *   https://img.shields.io/endpoint?url=<site>/badges/sp.json
 * https://shields.io/badges/endpoint-badge
 */
export interface ShieldsEndpoint {
  schemaVersion: 1;
  label: string;
  message: string;
  color: string;
  /** Quanto o shields.io guarda o selo; o mínimo aceito é 300 s. */
  cacheSeconds: number;
}

type BadgeState = ServiceStateValue | 'STALE';

const BADGE_MESSAGE: Record<BadgeState, { message: string; color: string }> = {
  OPERATIONAL: { message: 'no ar', color: 'brightgreen' },
  CONTINGENCY: { message: 'em contingência', color: 'orange' },
  SLOWDOWN: { message: 'instável', color: 'yellow' },
  DOWN: { message: 'fora do ar', color: 'red' },
  ERROR: { message: 'sem dados', color: 'lightgrey' },
  STALE: { message: 'desatualizado', color: 'lightgrey' },
};

function badge(label: string, state: BadgeState): ShieldsEndpoint {
  return { schemaVersion: 1, label, ...BADGE_MESSAGE[state], cacheSeconds: 300 };
}

/** Pior estado entre os informados; "sem dados" só quando não há outro. */
function worstState(states: readonly ServiceStateValue[]): ServiceStateValue {
  const known = states.filter((s) => s !== 'ERROR');
  if (known.length === 0) return 'ERROR';
  return known.reduce((worst, s) => (STATE_SEVERITY[s] > STATE_SEVERITY[worst] ? s : worst));
}

/**
 * Os JSONs dos selos, com o caminho relativo à raiz do site:
 * `badges/sp.json` (pior estado entre os documentos da UF) e
 * `badges/nfe-sp.json` (um serviço). Nomes em minúsculas, como as páginas.
 *
 * Um arquivo não sabe a própria idade: com a coleta parada ninguém o regrava, e o selo
 * segue com o último estado até o deploy seguinte. Aqui só se evita publicar como
 * atual uma leitura que já nasce velha (um deploy com a coleta parada, a imagem do
 * self-host). Para um selo que percebe sozinho, há o SVG do Worker.
 */
export function renderBadges(
  status: StatusSnapshotDTO,
  now: number = Date.now()
): { path: string; content: string }[] {
  const stale = isStale(Date.parse(status.generatedAt), now);
  const shown = (state: ServiceStateValue): BadgeState =>
    stale && state !== 'ERROR' ? 'STALE' : state;
  const files: { path: string; content: string }[] = [];
  for (const uf of ALL_UFS) {
    const services = status.services.filter((s) => s.uf === uf);
    if (services.length === 0) continue;
    const state = worstState(services.map((s) => s.state));
    files.push({
      path: `badges/${uf.toLowerCase()}.json`,
      content: JSON.stringify(badge(`SEFAZ-${uf}`, shown(state))),
    });
  }
  for (const s of status.services) {
    const doc = DOC_LABEL[s.document] ?? s.document;
    files.push({
      path: `badges/${s.document.toLowerCase()}-${s.uf.toLowerCase()}.json`,
      content: JSON.stringify(badge(`${doc} ${s.uf}`, shown(s.state))),
    });
  }
  return files;
}

/**
 * `badges/nfse.json`: o selo da NFS-e Nacional, uma só para o país, com o pior estado entre as
 * APIs de produção. O ambiente de testes não conta.
 */
export function renderNfseBadge(
  file: NfseFileDTO,
  now: number = Date.now()
): { path: string; content: string } {
  const status = worstNfseStatus(file);
  const state = status === null ? 'ERROR' : isNfseStale(file, now) ? 'STALE' : NFSE_STATE[status];
  const look = badge('NFS-e Nacional', state);
  // A página da NFS-e diz "Lenta", e não "Instável".
  const content = state === 'SLOWDOWN' ? { ...look, message: 'lenta' } : look;
  return { path: 'badges/nfse.json', content: JSON.stringify(content) };
}
