import { ALL_UFS, DocumentType, type UF } from '@monitor-sefaz/catalog';
import type {
  AuthorizerDetailDTO,
  DetailSnapshotDTO,
  HistoryPointDTO,
  ServiceStateValue,
  ServiceStatusDTO,
} from '@monitor-sefaz/contracts';
import { sourceRank } from './sources.js';
import { DOCUMENTS, epecBlocked, svcOf } from './ufFacts.js';

/**
 * O que a aba de contingência calcula. Tudo sai do que o painel já carrega
 * (snapshot de status, séries do histórico e details.json) e do catalog: nada
 * de arquivo novo nem trabalho extra no Worker.
 */

/** Uma modalidade de contingência de um documento. */
export interface ContingencyMode {
  /** Nome como o mercado conhece: "SVC-AN", "EPEC", "Off-line"… */
  name: string;
  /** Valor do campo tpEmis, quando o manual do documento o fixa. */
  tpEmis?: string;
  /** O que fazer, em uma ou duas frases. */
  description: string;
}

export interface DocumentContingency {
  modes: ContingencyMode[];
  /** Ressalva do documento: o que o monitor não sabe ou não mapeia. */
  note?: string;
}

/**
 * Modalidades de contingência de cada documento, segundo os manuais de
 * orientação (MOC) de cada um. É texto de referência: a ativação, os prazos e
 * os detalhes valem conforme a legislação de cada UF.
 */
export const CONTINGENCY_MODES: Record<DocumentType, DocumentContingency> = {
  [DocumentType.NFe]: {
    modes: [
      {
        name: 'SVC-AN / SVC-RS',
        tpEmis: '6 / 7',
        description:
          'Autorização por um ambiente virtual de contingência, quando a SEFAZ ativa o SVC. Cada UF tem o seu: veja a lista nesta página.',
      },
      {
        name: 'EPEC',
        tpEmis: '4',
        description:
          'Evento Prévio de Emissão em Contingência, registrado no Ambiente Nacional. A nota é transmitida à SEFAZ quando o serviço volta.',
      },
      {
        name: 'FS-DA',
        tpEmis: '5',
        description:
          'DANFE impresso em formulário de segurança, com a transmissão da nota assim que o serviço volta.',
      },
    ],
  },
  [DocumentType.NFCe]: {
    modes: [
      {
        name: 'Off-line',
        tpEmis: '9',
        description:
          'Emite e imprime o DANFE NFC-e sem esperar a autorização, e transmite as notas no prazo da legislação da UF. A NFC-e não usa SVC.',
      },
    ],
  },
  [DocumentType.CTe]: {
    modes: [
      {
        name: 'SVC-RS / SVC-SP',
        tpEmis: '7 / 8',
        description:
          'Autorização por um ambiente virtual de contingência, quando a SEFAZ de origem ativa o SVC. Cada UF tem o seu: veja a lista nesta página.',
      },
      {
        name: 'EPEC',
        tpEmis: '4',
        description: 'Evento prévio registrado no SVC, com a transmissão do CT-e depois.',
      },
      {
        name: 'FS-DA',
        tpEmis: '5',
        description: 'DACTE em formulário de segurança, com a transmissão do CT-e depois.',
      },
    ],
  },
  [DocumentType.MDFe]: {
    modes: [
      {
        name: 'Off-line',
        tpEmis: '2',
        description:
          'Emite o MDF-e e imprime o DAMDFE em contingência, e transmite o manifesto assim que o serviço volta.',
      },
    ],
  },
  [DocumentType.DCe]: {
    modes: [],
    note: 'O monitor ainda não mapeia a contingência da DC-e. Consulte o manual do documento.',
  },
  [DocumentType.BPe]: {
    modes: [
      {
        name: 'Off-line',
        description:
          'Emissão em contingência off-line, com a transmissão do bilhete depois. Confira o tpEmis e o prazo no manual do BP-e.',
      },
    ],
  },
  [DocumentType.NFCom]: {
    modes: [
      {
        name: 'Off-line',
        description:
          'Emissão em contingência off-line, com a transmissão da nota depois. Confira o tpEmis e o prazo no manual da NFCom.',
      },
    ],
  },
  [DocumentType.NF3e]: {
    modes: [
      {
        name: 'Off-line',
        description:
          'Emissão em contingência off-line, com a transmissão da nota depois. Confira o tpEmis e o prazo no manual da NF3e.',
      },
    ],
  },
};

/**
 * As modalidades do documento, com a ressalva das UFs em que o EPEC é rejeitado.
 * Com `uf`, só as que valem naquele estado: o EPEC da NF-e some no PR e na PB.
 */
export function contingencyModes(document: DocumentType, uf?: UF): ContingencyMode[] {
  const { modes } = CONTINGENCY_MODES[document];
  const blocked = ALL_UFS.filter((u) => epecBlocked(document, u)).sort();
  if (blocked.length === 0) return modes;
  if (uf) return blocked.includes(uf) ? modes.filter((m) => m.name !== 'EPEC') : modes;
  return modes.map((m) =>
    m.name === 'EPEC'
      ? { ...m, description: `${m.description} Não é aceito em: ${blocked.join(', ')}.` }
      : m
  );
}

const docRank = (document: string): number => {
  const i = DOCUMENTS.indexOf(document as DocumentType);
  return i === -1 ? DOCUMENTS.length : i;
};

/** Os serviços em contingência agora, na ordem dos documentos e depois por UF. */
export function servicesInContingency(services: readonly ServiceStatusDTO[]): ServiceStatusDTO[] {
  return services
    .filter((s) => s.state === 'CONTINGENCY')
    .sort((a, b) => docRank(a.document) - docRank(b.document) || a.uf.localeCompare(b.uf));
}

/** Chave da matriz documento × UF. */
export const cellKey = (document: string, uf: string): string => `${document}:${uf}`;

/** O serviço de cada par documento × UF, para a matriz. */
export function serviceMatrix(
  services: readonly ServiceStatusDTO[]
): Map<string, ServiceStatusDTO> {
  return new Map(services.map((s) => [cellKey(s.document, s.uf), s]));
}

/**
 * Desde quando o serviço está em contingência, pela série do histórico: o
 * primeiro ponto da sequência de contingência que chega até o fim. `null`
 * quando a série não termina em contingência (ou nem existe).
 */
export function contingencySince(points: readonly HistoryPointDTO[] | undefined): string | null {
  if (!points || points.length === 0) return null;
  const sorted = [...points].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  let since: string | null = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const point = sorted[i];
    if (!point || point.state !== 'CONTINGENCY') break;
    since = point.timestamp;
  }
  return since;
}

/** Os documentos que usam SVC, na ordem em que a aba os mostra. */
export const SVC_DOCUMENTS = [DocumentType.NFe, DocumentType.CTe] as const;

/** As UFs que vão para cada SVC do documento, segundo o catalog. */
export function svcUfs(document: DocumentType): { svc: string; ufs: UF[] }[] {
  const bySvc = new Map<string, UF[]>();
  for (const uf of ALL_UFS) {
    const svc = svcOf(document, uf);
    if (!svc) continue;
    bySvc.set(svc, [...(bySvc.get(svc) ?? []), uf]);
  }
  return [...bySvc.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([svc, ufs]) => ({ svc, ufs: [...ufs].sort() }));
}

/** As UFs que vão para cada SVC da NF-e, segundo o catalog. */
export function nfeSvcUfs(): { svc: string; ufs: UF[] }[] {
  return svcUfs(DocumentType.NFe);
}

/** Pior primeiro: o mesmo critério do painel. */
const SEVERITY: Record<ServiceStateValue, number> = {
  DOWN: 4,
  SLOWDOWN: 3,
  ERROR: 2,
  CONTINGENCY: 1,
  OPERATIONAL: 0,
};

/**
 * Estado de um SVC em produção, pelo details.json: o pior estado
 * entre as operações publicadas pela fonte de maior precedência. `null`
 * quando a coleta não trouxe esse autorizador.
 */
export function svcState(
  details: DetailSnapshotDTO | undefined,
  svc: string,
  document: DocumentType = DocumentType.NFe
): ServiceStateValue | null {
  const candidates = (details?.authorizers ?? []).filter(
    (d) =>
      d.document === document &&
      d.authorizer === svc &&
      d.environment === 'production' &&
      d.operations.length > 0
  );
  const best = candidates.reduce<AuthorizerDetailDTO | undefined>(
    (b, d) => (!b || sourceRank(d.source) < sourceRank(b.source) ? d : b),
    undefined
  );
  if (!best) return null;
  return best.operations.reduce<ServiceStateValue>(
    (worst, op) => (SEVERITY[op.state] > SEVERITY[worst] ? op.state : worst),
    'OPERATIONAL'
  );
}

/**
 * A entrada em contingência mais recente da série (7 dias): o serviço e o
 * primeiro ponto daquela sequência. `null` quando nenhum serviço passou por
 * contingência no período.
 */
export function lastContingencyStart(
  series: Readonly<Record<string, readonly HistoryPointDTO[]>> | undefined
): { id: string; since: string } | null {
  if (!series) return null;
  let best: { id: string; since: string } | null = null;
  for (const [id, points] of Object.entries(series)) {
    const sorted = [...points].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    let previous: string | undefined;
    for (const point of sorted) {
      const starts = point.state === 'CONTINGENCY' && previous !== 'CONTINGENCY';
      if (starts && (!best || Date.parse(point.timestamp) > Date.parse(best.since))) {
        best = { id, since: point.timestamp };
      }
      previous = point.state;
    }
  }
  return best;
}
