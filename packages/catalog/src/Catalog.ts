import {
  DocumentType,
  Environment,
  type AuthorizerCode,
  type EnvironmentKey,
  type UF,
} from './types.js';
import { UF_INFO, ALL_UFS } from './uf-info.js';
import { ENDPOINTS } from './endpoints.js';
import {
  UF_AUTHORIZERS,
  UF_CONTINGENCY_AUTHORIZERS,
  UFS_WITH_SVC_ALWAYS_ACTIVE,
  UFS_WITHOUT_EPEC,
  DEFAULT_AUTHORIZER,
  VIRTUAL_AUTHORIZER_CUF,
} from './authorizers.js';

/**
 * Fração mínima padrão do catálogo que uma coleta precisa cobrir para ser
 * considerada confiável. Override por env onde aplicável (ex.: MIN_COVERAGE_RATIO
 * no collector). Compartilhado para collector e API usarem o MESMO piso.
 */
export const DEFAULT_MIN_COVERAGE_RATIO = 0.75;

/** Entrada resolvida do catálogo para uma combinação documento+UF+ambiente. */
export interface CatalogEntry {
  readonly document: DocumentType;
  readonly uf: UF;
  readonly authorizer: AuthorizerCode;
  readonly environment: Environment;
  /** Código IBGE enviado no envelope (da UF física ou do autorizador virtual). */
  readonly cUF: number;
  readonly url: string;
}

function environmentKey(environment: Environment): EnvironmentKey {
  return environment === Environment.Production ? 'production' : 'homologation';
}

/**
 * Fonte de verdade dos dados estáticos da SEFAZ.
 *
 * Encapsula endpoints, metadados de UF e a resolução de autorizadores, expondo
 * uma API estável que o motor de consulta (`@monitor-sefaz/core`) consome sem
 * conhecer o formato interno dos dados.
 */
export class Catalog {
  /** Resolve o autorizador responsável por uma UF em um dado documento. */
  public resolveAuthorizer(document: DocumentType, uf: UF): AuthorizerCode {
    return UF_AUTHORIZERS[document][uf] ?? DEFAULT_AUTHORIZER;
  }

  /**
   * Ambiente de contingência (SVC) que atende a UF no documento, ou `null`
   * quando o documento não usa SVC: só NF-e e CT-e usam.
   */
  public resolveContingency(document: DocumentType, uf: UF): AuthorizerCode | null {
    return UF_CONTINGENCY_AUTHORIZERS[document]?.[uf] ?? null;
  }

  /**
   * O EPEC está vedado para o documento na UF? `false` não quer dizer que o
   * documento tenha EPEC: só NF-e e CT-e (e a NFC-e, em algumas UFs) o preveem.
   */
  public isEpecBlocked(document: DocumentType, uf: UF): boolean {
    return UFS_WITHOUT_EPEC[document]?.includes(uf) ?? false;
  }

  /**
   * O SVC da UF fica ativo por tempo indeterminado no documento, sem depender de
   * uma ativação da SEFAZ a cada queda?
   */
  public isContingencyAlwaysActive(document: DocumentType, uf: UF): boolean {
    return UFS_WITH_SVC_ALWAYS_ACTIVE[document]?.includes(uf) ?? false;
  }

  /**
   * Resolve a entrada completa (autorizador + URL + cUF) para
   * documento+UF+ambiente. Retorna `null` quando não há endpoint cadastrado.
   */
  public resolve(document: DocumentType, uf: UF, environment: Environment): CatalogEntry | null {
    const authorizer = this.resolveAuthorizer(document, uf);
    const url = ENDPOINTS[document][environmentKey(environment)][authorizer];
    if (!url) {
      return null;
    }

    return {
      document,
      uf,
      authorizer,
      environment,
      cUF: UF_INFO[uf].cUF,
      url,
    };
  }

  /**
   * Lista todas as entradas com endpoint cadastrado para um documento e
   * ambiente: usado pelo scheduler para varrer todos os serviços.
   */
  public list(document: DocumentType, environment: Environment): CatalogEntry[] {
    const entries: CatalogEntry[] = [];
    for (const uf of ALL_UFS) {
      const entry = this.resolve(document, uf, environment);
      if (entry) {
        entries.push(entry);
      }
    }
    return entries;
  }

  /** Lista todas as entradas de todos os documentos para um ambiente. */
  public listAll(environment: Environment): CatalogEntry[] {
    return Object.values(DocumentType).flatMap((document) => this.list(document, environment));
  }

  /**
   * Uma coleta cobre o catálogo o bastante para ser confiável? Abaixo do piso
   * (fração do total esperado), presume-se falha das fontes, e não uma queda real
   * da SEFAZ, que ainda retorna os serviços com state DOWN/ERROR. Compartilhado
   * entre collector (aborta a publicação) e API (não grava a rodada).
   */
  public meetsCoverageFloor(
    collectedCount: number,
    environment: Environment,
    ratio = DEFAULT_MIN_COVERAGE_RATIO
  ): boolean {
    const expected = this.listAll(environment).length;
    return collectedCount >= Math.floor(expected * ratio);
  }

  /** Código IBGE de um autorizador virtual (SVRS/SVAN/AN/...), se houver. */
  public virtualCUF(authorizer: AuthorizerCode): number | undefined {
    return VIRTUAL_AUTHORIZER_CUF[authorizer];
  }
}
