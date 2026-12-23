import { DocumentType, type AuthorizerCode, type UF } from './types.js';
import { ALL_UFS } from './uf-info.js';

/**
 * Mapa UF → autorizador, por documento.
 *
 * Vários estados não mantêm autorizador próprio e delegam a um ambiente virtual:
 * - SVAN (Sefaz Virtual do Ambiente Nacional): MA (apenas NF-e modelo 55).
 * - SVRS (Sefaz Virtual do RS): a grande maioria dos demais.
 *
 * O mapeamento VARIA por documento: e até por modelo: NF-e (55) e NFC-e (65)
 * divergem (ex: BA e PE têm ambiente próprio só na NF-e; MA usa SVAN na NF-e e
 * SVRS na NFC-e). Fonte: nfephp-org/sped-nfe (storage/autorizadores.json).
 */

/** UFs com autorizador próprio na NF-e (modelo 55). */
const NFE_OWN_AUTHORIZERS: UF[] = ['AM', 'BA', 'GO', 'MG', 'MS', 'MT', 'PE', 'PR', 'RS', 'SP'];

function buildNFeAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    if (NFE_OWN_AUTHORIZERS.includes(uf)) {
      map[uf] = uf; // autorizador estadual próprio
    } else if (uf === 'MA') {
      map[uf] = 'SVAN';
    } else {
      map[uf] = 'SVRS';
    }
  }
  return map;
}

/** UFs com autorizador próprio na NFC-e (modelo 65), BA, PE e MA delegam aqui. */
const NFCE_OWN_AUTHORIZERS: UF[] = ['AM', 'GO', 'MG', 'MS', 'MT', 'PR', 'RS', 'SP'];

function buildNFCeAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = NFCE_OWN_AUTHORIZERS.includes(uf) ? uf : 'SVRS';
  }
  return map;
}

const NFE_AUTHORIZERS = buildNFeAuthorizerMap();
const NFCE_AUTHORIZERS = buildNFCeAuthorizerMap();

/**
 * UFs com autorizador CT-e próprio. AP, PE e RR usam a Sefaz Virtual de São Paulo
 * (SVSP); as demais delegam ao SVRS. Fonte: "Relação de Serviços Web" do Portal do
 * CT-e ("Estados que utilizam a SVSP: AP, PE, RR"), conferida em 2026-11-10; confere
 * com o nfephp-org/sped-cte (storage/autorizadores.json).
 */
const CTE_OWN_AUTHORIZERS: UF[] = ['MG', 'MS', 'MT', 'PR', 'RS', 'SP'];
const CTE_SVSP_UFS: UF[] = ['AP', 'PE', 'RR'];

function buildCTeAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    if (CTE_OWN_AUTHORIZERS.includes(uf)) {
      map[uf] = uf;
    } else if (CTE_SVSP_UFS.includes(uf)) {
      map[uf] = 'SVSP';
    } else {
      map[uf] = 'SVRS';
    }
  }
  return map;
}

/**
 * MDF-e e DC-e são centralizados: todas as UFs são atendidas pelo SVRS.
 */
function buildCentralizedSVRSMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = 'SVRS';
  }
  return map;
}

/**
 * UFs com autorizador BP-e próprio; as demais, inclusive o RS, delegam ao SVRS.
 * Fonte: "Relação de Serviços Web" do Portal do BP-e (dfe-portal.svrs.rs.gov.br/Bpe/Servicos),
 * que confere com nfephp-org/sped-bpe (storage/autorizadores.json).
 */
const BPE_OWN_AUTHORIZERS: UF[] = ['MG', 'MS', 'MT', 'PR', 'SP'];

function buildBPeAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = BPE_OWN_AUTHORIZERS.includes(uf) ? uf : 'SVRS';
  }
  return map;
}

/**
 * UFs com autorizador NFCom (modelo 62) próprio; as demais delegam ao SVRS.
 * Fonte: "Relação de Serviços Web" do Portal da NFCom no SVRS
 * (dfe-portal.svrs.rs.gov.br/Nfcom/Servicos, autorizadores MG, MS, MT e SVRS),
 * que confere com o nfephp-org/sped-nfcom (storage/autorizadores.json).
 */
const NFCOM_OWN_AUTHORIZERS: UF[] = ['MG', 'MS', 'MT'];

function buildNFComAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = NFCOM_OWN_AUTHORIZERS.includes(uf) ? uf : 'SVRS';
  }
  return map;
}

/**
 * UFs com autorizador NF3e (modelo 66) próprio; as demais delegam ao SVRS. Não há
 * tabela oficial UF a UF: o MOC do NF3e (item 3) põe os webservices na SEFAZ da UF
 * "exceto quando a UF utilizar serviços de SEFAZ Virtual", e a "Relação de
 * Serviços Web" do SVRS (dfe-portal.svrs.rs.gov.br/Nf3e/Servicos) só lista
 * webservices próprios de MG, MS, MT e PR, sendo o SVRS a única SEFAZ Virtual do
 * NF3e. Logo, essas quatro são próprias e as outras 23 UFs usam o SVRS.
 */
const NF3E_OWN_AUTHORIZERS: UF[] = ['MG', 'MS', 'MT', 'PR'];

function buildNF3eAuthorizerMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = NF3E_OWN_AUTHORIZERS.includes(uf) ? uf : 'SVRS';
  }
  return map;
}

const CTE_AUTHORIZERS = buildCTeAuthorizerMap();
const BPE_AUTHORIZERS = buildBPeAuthorizerMap();
const NFCOM_AUTHORIZERS = buildNFComAuthorizerMap();
const NF3E_AUTHORIZERS = buildNF3eAuthorizerMap();
const CENTRALIZED_SVRS = buildCentralizedSVRSMap();

/**
 * Autorizador padrão usado quando uma UF não está mapeada explicitamente
 * para um documento.
 */
export const DEFAULT_AUTHORIZER: AuthorizerCode = 'SVRS';

export const UF_AUTHORIZERS: Readonly<Record<DocumentType, Partial<Record<UF, AuthorizerCode>>>> = {
  [DocumentType.NFe]: NFE_AUTHORIZERS,
  [DocumentType.NFCe]: NFCE_AUTHORIZERS,
  [DocumentType.CTe]: CTE_AUTHORIZERS,
  [DocumentType.MDFe]: CENTRALIZED_SVRS,
  [DocumentType.DCe]: CENTRALIZED_SVRS,
  [DocumentType.BPe]: BPE_AUTHORIZERS,
  [DocumentType.NFCom]: NFCOM_AUTHORIZERS,
  [DocumentType.NF3e]: NF3E_AUTHORIZERS,
};

/**
 * UFs cuja NF-e vai para o SVC-RS quando a contingência é ativada; as demais
 * vão para o SVC-AN. Quem autoriza no SVRS fica no SVC-AN (o SVC-RS roda na
 * mesma infraestrutura do SVRS) e o SVAN fica no SVC-RS; os autorizadores
 * próprios se dividem entre os dois. Fonte: Portal Nacional da NF-e, "Relação
 * de Serviços Web" (confere com nfephp-org/sped-nfe, src/Factories/Contingency.php).
 */
const NFE_SVCRS_UFS: UF[] = ['AM', 'BA', 'GO', 'MA', 'MS', 'MT', 'PE', 'PR'];

function buildNFeContingencyMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = NFE_SVCRS_UFS.includes(uf) ? 'SVCRS' : 'SVCAN';
  }
  return map;
}

/**
 * UFs cujo CT-e vai para o SVC-RS (tpEmis 7) quando a contingência é ativada;
 * as demais, inclusive as que autorizam no SVRS, vão para o SVC-SP (tpEmis 8).
 * Fontes, conferidas em 2026-12-16: guia de webservices do CT-e da FlexDocs
 * (flexdocs.net/guiaCTe/WS.html), o artigo de contingência do CT-e da NS
 * Tecnologia (blog.nstecnologia.com.br/contingencia-ct-e) e a Receita Estadual
 * do RS, que manda quem usa o SVRS para o SVC-SP.
 */
const CTE_SVCRS_UFS: UF[] = ['AP', 'MS', 'MT', 'PE', 'RR', 'SP'];

function buildCTeContingencyMap(): Record<UF, AuthorizerCode> {
  const map = {} as Record<UF, AuthorizerCode>;
  for (const uf of ALL_UFS) {
    map[uf] = CTE_SVCRS_UFS.includes(uf) ? 'SVCRS' : 'SVCSP';
  }
  return map;
}

/**
 * Mapa documento → UF → ambiente de contingência (SVC). Só NF-e e CT-e usam
 * SVC: os demais documentos têm contingência off-line ou EPEC.
 */
export const UF_CONTINGENCY_AUTHORIZERS: Readonly<
  Partial<Record<DocumentType, Partial<Record<UF, AuthorizerCode>>>>
> = {
  [DocumentType.NFe]: buildNFeContingencyMap(),
  [DocumentType.CTe]: buildCTeContingencyMap(),
};

/**
 * UFs cujas notas não podem usar o EPEC, por documento. Desde 05/10/2026 o
 * Ambiente Nacional rejeita o EPEC da NF-e de quem emite no PR e na PB (Ajuste
 * SINIEF 25/2026 e NT 2014.001, a partir da v1.40). A nota técnica é da NF-e: o
 * EPEC do CT-e não muda. Conferido em 2026-12-23.
 */
export const UFS_WITHOUT_EPEC: Readonly<Partial<Record<DocumentType, readonly UF[]>>> = {
  [DocumentType.NFe]: ['PB', 'PR'],
};

/**
 * UFs cujo SVC fica ativo por tempo indeterminado, por documento: a contingência
 * não espera a SEFAZ ativar. No PR, a Receita Estadual deixou a SVC-RS da NF-e
 * assim quando o EPEC acabou. Conferido em 2026-12-23.
 */
export const UFS_WITH_SVC_ALWAYS_ACTIVE: Readonly<Partial<Record<DocumentType, readonly UF[]>>> = {
  [DocumentType.NFe]: ['PR'],
};

/**
 * Códigos IBGE (`cUF`) dos autorizadores virtuais/nacionais, usados no envelope
 * SOAP quando o alvo não corresponde a uma UF física.
 */
export const VIRTUAL_AUTHORIZER_CUF: Partial<Record<AuthorizerCode, number>> = {
  SVAN: 91,
  AN: 91,
  SVCAN: 91,
  SVRS: 90,
  SVCRS: 90,
};
