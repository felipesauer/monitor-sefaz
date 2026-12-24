import {
  Catalog,
  Environment,
  type AuthorizerCode,
  type CatalogEntry,
  DocumentType,
} from '@monitor-sefaz/catalog';
import type { CollectedStatus } from '../availability/AvailabilityCollector.js';
import { SefaPrProvider, type SefaPrFetcher } from './SefaPrProvider.js';
import type { SefaPrAuthorizerStatus } from './SefaPrParser.js';
import { brasiliaTime } from '../domain/brasiliaTime.js';
import { readError } from '../domain/readError.js';

/** Leitura da SEFA-PR mais velha que isto fica de fora: três rodadas de 5 minutos. */
export const SEFAPR_MAX_AGE_MS = 15 * 60_000;

/** O autorizador nacional, que já tem fonte oficial própria (o portal do SVRS). */
const SHARED_AUTHORIZER: AuthorizerCode = 'SVRS';

/**
 * Autorizadores próprios no catálogo que a SEFA-PR publica em outro lugar: a NF3e
 * de MS e MT aparece no SVRS. Não contam como esperados.
 */
const KNOWN_DIVERGENCES: Partial<Record<DocumentType, readonly AuthorizerCode[]>> = {
  [DocumentType.NF3e]: ['MS', 'MT'],
};

/**
 * Fonte de status do Monitor Nacional DF-e (SEFA-PR) para os autorizadores
 * próprios que nenhuma página pública cobre. Só devolve o serviço quando o
 * autorizador da UF no catálogo é o mesmo que a SEFA-PR publica: onde os dois
 * divergem (a NF3e de MS e MT, que a API põe no SVRS), o serviço fica sem leitura
 * em vez de herdar o status de outro servidor. Leitura velha também fica de fora,
 * para uma sonda parada não aparecer como operacional.
 */
export class SefaPrCollector {
  public readonly name = 'sefapr';
  private error?: string;
  private publishedAuthorizers = new Map<DocumentType, ReadonlySet<string>>();

  constructor(
    private readonly provider: SefaPrProvider,
    private readonly catalog = new Catalog(),
    private readonly now: () => number = () => Date.now(),
    private readonly maxAgeMs = SEFAPR_MAX_AGE_MS
  ) {}

  public static create(fetcher: SefaPrFetcher, catalog = new Catalog()): SefaPrCollector {
    return new SefaPrCollector(new SefaPrProvider(fetcher), catalog);
  }

  public supportedDocuments(): DocumentType[] {
    return this.provider.supportedDocuments();
  }

  /**
   * Os serviços de autorizador próprio do catálogo, menos as divergências
   * conhecidas (`KNOWN_DIVERGENCES`). A lista é fixa: se saísse só do que a API
   * respondeu, um campo renomeado daria 0 de 0 e a fonte sumiria sem aviso. Antes
   * da primeira rodada, ou quando o documento não trouxe nenhum autorizador
   * próprio (falhou ou mudou de formato), conta o catálogo inteiro.
   */
  public expectedServices(): number {
    return this.supportedDocuments().reduce((total, document) => {
      const published = this.publishedAuthorizers.get(document);
      const entries = this.ownAuthorizerEntries(document);
      if (!published || !entries.some((e) => published.has(e.authorizer))) {
        return total + entries.length;
      }
      const divergent = KNOWN_DIVERGENCES[document] ?? [];
      return (
        total +
        entries.filter((e) => !divergent.includes(e.authorizer) || published.has(e.authorizer))
          .length
      );
    }, 0);
  }

  /** O que a última coleta não conseguiu ler, e por quê. */
  public lastError(): string | undefined {
    return this.error;
  }

  public async collect(): Promise<CollectedStatus[]> {
    const documents = this.supportedDocuments();
    const fetched = await Promise.allSettled(documents.map((d) => this.provider.fetch(d)));
    this.error = readError(documents, fetched);

    const published = new Map<DocumentType, ReadonlySet<string>>();
    const collected = documents.flatMap((document, i) => {
      const result = fetched[i];
      if (result?.status !== 'fulfilled') return [];
      const byAuthorizer = new Map(result.value.map((s) => [s.authorizerId, s]));
      published.set(document, new Set(byAuthorizer.keys()));
      return this.ownAuthorizerEntries(document).flatMap((entry) =>
        this.toCollected(entry, byAuthorizer.get(entry.authorizer))
      );
    });
    this.publishedAuthorizers = published;
    return collected;
  }

  private ownAuthorizerEntries(document: DocumentType): CatalogEntry[] {
    return this.catalog
      .list(document, Environment.Production)
      .filter((entry) => entry.authorizer !== SHARED_AUTHORIZER);
  }

  private toCollected(
    entry: CatalogEntry,
    status: SefaPrAuthorizerStatus | undefined
  ): CollectedStatus[] {
    if (!status?.state || this.isStale(status.updatedAt)) return [];
    return [
      {
        document: entry.document,
        uf: entry.uf,
        authorizer: entry.authorizer,
        state: status.state,
        cStat: status.cStat,
        latencyMs: 0,
        source: 'sefapr',
        sourceCheckedAt: brasiliaTime.format(new Date(status.updatedAt)),
      },
    ];
  }

  private isStale(updatedAt: string): boolean {
    const readAt = Date.parse(updatedAt);
    return Number.isNaN(readAt) || this.now() - readAt > this.maxAgeMs;
  }
}
