import {
  ALL_UFS,
  Catalog,
  DocumentType,
  REGIONS,
  UF_INFO,
  type AuthorizerCode,
  type Region,
  type UF,
} from '@monitor-sefaz/catalog';

/** O que as páginas por UF dizem sobre cada estado, derivado do catalog. */

const catalog = new Catalog();

/** Os oito documentos, na ordem em que o site os apresenta. */
export const DOCUMENTS: readonly DocumentType[] = [
  DocumentType.NFe,
  DocumentType.NFCe,
  DocumentType.CTe,
  DocumentType.MDFe,
  DocumentType.DCe,
  DocumentType.BPe,
  DocumentType.NFCom,
  DocumentType.NF3e,
];

export interface UfAuthorization {
  document: DocumentType;
  authorizer: AuthorizerCode;
  /** A própria SEFAZ da UF autoriza (autorizador estadual). */
  own: boolean;
}

/** Quem autoriza cada documento na UF. */
export function ufAuthorizations(uf: UF): UfAuthorization[] {
  return DOCUMENTS.map((document) => {
    const authorizer = catalog.resolveAuthorizer(document, uf);
    return { document, authorizer, own: authorizer === uf };
  });
}

const byName = (a: UF, b: UF): number => UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR');

/**
 * As outras UFs que o mesmo autorizador atende no documento: as que caem
 * junto quando ele cai.
 */
export function ufsSharingAuthorizer(document: DocumentType, uf: UF): UF[] {
  const authorizer = catalog.resolveAuthorizer(document, uf);
  return ALL_UFS.filter(
    (other) => other !== uf && catalog.resolveAuthorizer(document, other) === authorizer
  ).sort(byName);
}

/**
 * O SVC para onde vai o documento da UF quando a contingência é ativada, ou
 * `null` quando o documento não usa SVC (só NF-e e CT-e usam).
 */
export function svcOf(document: DocumentType, uf: UF): AuthorizerCode | null {
  return catalog.resolveContingency(document, uf);
}

/** O SVC para onde vai a NF-e da UF quando a contingência é ativada. */
export function nfeContingency(uf: UF): AuthorizerCode | null {
  return svcOf(DocumentType.NFe, uf);
}

/** O SVC para onde vai o CT-e da UF quando a contingência é ativada. */
export function cteContingency(uf: UF): AuthorizerCode | null {
  return svcOf(DocumentType.CTe, uf);
}

/** O EPEC é rejeitado para o documento na UF (hoje, a NF-e do PR e da PB). */
export function epecBlocked(document: DocumentType, uf: UF): boolean {
  return catalog.isEpecBlocked(document, uf);
}

/** O SVC da UF fica ativo por tempo indeterminado, sem esperar a SEFAZ ativar. */
export function svcAlwaysActive(document: DocumentType, uf: UF): boolean {
  return catalog.isContingencyAlwaysActive(document, uf);
}

/** Valor do tpEmis de cada SVC, por documento, segundo os manuais. */
export const SVC_TP_EMIS: Partial<Record<DocumentType, Partial<Record<string, number>>>> = {
  [DocumentType.NFe]: { SVCAN: 6, SVCRS: 7 },
  [DocumentType.CTe]: { SVCRS: 7, SVCSP: 8 },
};

/** As UFs de cada região, na ordem do IBGE e em ordem alfabética dentro dela. */
export const UFS_BY_REGION: readonly { region: Region; ufs: readonly UF[] }[] = REGIONS.map(
  (region) => ({
    region,
    ufs: ALL_UFS.filter((uf) => UF_INFO[uf].regiao === region).sort(byName),
  })
);

/** Os estados que um autorizador atende num documento. */
export interface AuthorizerCoverage {
  document: DocumentType;
  ufs: UF[];
}

/**
 * O que um autorizador autoriza: cada documento em que ele atende pelo menos
 * um estado, com os estados em ordem alfabética do nome.
 */
export function authorizerCoverage(code: AuthorizerCode): AuthorizerCoverage[] {
  return DOCUMENTS.map((document) => ({
    document,
    ufs: ALL_UFS.filter((uf) => catalog.resolveAuthorizer(document, uf) === code).sort(byName),
  })).filter((c) => c.ufs.length > 0);
}

/** Os documentos que um autorizador atende num estado. */
export function documentsBy(code: AuthorizerCode, uf: UF): DocumentType[] {
  return DOCUMENTS.filter((document) => catalog.resolveAuthorizer(document, uf) === code);
}

/**
 * Para qual SVC vão, num documento, os estados que o autorizador atende quando
 * a SEFAZ ativa a contingência: um grupo por SVC. Vazio quando o documento não
 * usa SVC.
 */
export function authorizerContingency(
  code: AuthorizerCode,
  document: DocumentType
): { svc: AuthorizerCode; ufs: UF[] }[] {
  const groups = new Map<AuthorizerCode, UF[]>();
  for (const uf of ALL_UFS) {
    if (catalog.resolveAuthorizer(document, uf) !== code) continue;
    const svc = catalog.resolveContingency(document, uf);
    if (!svc) continue;
    groups.set(svc, [...(groups.get(svc) ?? []), uf]);
  }
  return [...groups].map(([svc, ufs]) => ({ svc, ufs: ufs.sort(byName) }));
}
