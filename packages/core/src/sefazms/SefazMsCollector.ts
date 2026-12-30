import { Catalog, Environment, type CatalogEntry, type DocumentType } from '@monitor-sefaz/catalog';
import type { CollectedStatus } from '../availability/AvailabilityCollector.js';
import { stateToCStat } from '../domain/cstat.js';
import { SEFAZMS_MODELS, SefazMsParser, type SefazMsServiceStatus } from './SefazMsParser.js';
import { brasiliaTime } from '../domain/brasiliaTime.js';

/** Transporte HTTP injetável: recebe a URL e devolve o HTML da página. */
export type SefazMsFetcher = (url: string) => Promise<string>;

/** A página oficial de disponibilidade da SEFAZ-MS. */
export const SEFAZMS_STATUS_URL = 'https://disponibilidade.sefaz.ms.gov.br/';

/** Leitura mais velha que isto fica de fora: três rodadas de 5 minutos. */
export const SEFAZMS_MAX_AGE_MS = 15 * 60_000;

/** A última página lida com sucesso, para a rodada em que ela não responde. */
export interface SefazMsReadingStore {
  load(): readonly SefazMsServiceStatus[];
  save(statuses: readonly SefazMsServiceStatus[]): void;
}

/** Guarda a leitura na memória, para quem fica de pé entre as rodadas (a API). */
export function memoryReadingStore(): SefazMsReadingStore {
  let last: readonly SefazMsServiceStatus[] = [];
  return {
    load: () => last,
    save: (statuses) => {
      last = statuses;
    },
  };
}

/**
 * Fonte de status da página oficial de disponibilidade da SEFAZ-MS, que consulta
 * o webservice de status de cada documento de MS a cada minuto. Só responde pelos
 * serviços em que o autorizador de MS no catálogo é a própria SEFAZ-MS: um
 * documento de MS autorizado pelo SVRS (o MDF-e, o DC-e) fica com a fonte dele.
 * Uma página por rodada; leitura velha fica de fora.
 *
 * Quando a página não responde, vale a última leitura boa, com o horário dela e o mesmo
 * limite de idade: uma ou duas rodadas perdidas não deixam a NF3e de MS, que não tem
 * outra fonte, sem estado. O erro continua em `lastError`.
 */
export class SefazMsCollector {
  public readonly name = 'sefazms';
  private readonly parser = new SefazMsParser();
  private error: string | undefined;

  constructor(
    private readonly fetcher: SefazMsFetcher,
    private readonly catalog = new Catalog(),
    private readonly now: () => number = () => Date.now(),
    private readonly maxAgeMs = SEFAZMS_MAX_AGE_MS,
    private readonly url = SEFAZMS_STATUS_URL,
    private readonly store: SefazMsReadingStore = memoryReadingStore()
  ) {}

  public supportedDocuments(): DocumentType[] {
    return [...new Set(Object.values(SEFAZMS_MODELS))];
  }

  /** Os serviços de MS com autorizador próprio nos documentos que a página publica. */
  public expectedServices(): number {
    return this.entries().length;
  }

  public async collect(): Promise<CollectedStatus[]> {
    this.error = undefined;
    let statuses: readonly SefazMsServiceStatus[];
    try {
      statuses = this.parser.parse(await this.fetcher(this.url));
    } catch (err) {
      const previous = this.toServices(
        this.store.load().filter((s) => Date.parse(s.checkedAt) <= this.now())
      );
      if (previous.length === 0) throw err;
      const reason = err instanceof Error ? err.message : String(err);
      this.error = `${reason}; vale a leitura das ${previous[0]!.sourceCheckedAt}`;
      return previous;
    }
    this.store.save(statuses);
    return this.toServices(statuses);
  }

  /** Por que a página não foi lida na última rodada, quando valeu a leitura anterior. */
  public lastError(): string | undefined {
    return this.error;
  }

  private toServices(statuses: readonly SefazMsServiceStatus[]): CollectedStatus[] {
    const byDocument = new Map(statuses.map((s) => [s.document, s]));
    return this.entries().flatMap((entry) =>
      this.toCollected(entry, byDocument.get(entry.document))
    );
  }

  private entries(): CatalogEntry[] {
    return this.supportedDocuments().flatMap((document) =>
      this.catalog
        .list(document, Environment.Production)
        .filter((entry) => entry.uf === 'MS' && entry.authorizer === 'MS')
    );
  }

  private toCollected(
    entry: CatalogEntry,
    status: SefazMsServiceStatus | undefined
  ): CollectedStatus[] {
    if (!status?.state || this.isStale(status.checkedAt)) return [];
    return [
      {
        document: entry.document,
        uf: entry.uf,
        authorizer: entry.authorizer,
        state: status.state,
        // A página não publica o código: ele sai do estado, como na Receita.
        cStat: stateToCStat(status.state),
        latencyMs: 0,
        source: 'sefazms',
        sourceCheckedAt: brasiliaTime.format(new Date(status.checkedAt)),
      },
    ];
  }

  private isStale(checkedAt: string): boolean {
    const readAt = Date.parse(checkedAt);
    return Number.isNaN(readAt) || this.now() - readAt > this.maxAgeMs;
  }
}
