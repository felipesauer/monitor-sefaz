import { Catalog, Environment, type CatalogEntry, type DocumentType } from '@monitor-sefaz/catalog';
import type { CollectedStatus } from '../availability/AvailabilityCollector.js';
import { stateToCStat } from '../domain/cstat.js';
import { SEFAZMS_MODELS, SefazMsParser, type SefazMsServiceStatus } from './SefazMsParser.js';

/** Transporte HTTP injetável: recebe a URL e devolve o HTML da página. */
export type SefazMsFetcher = (url: string) => Promise<string>;

/** A página oficial de disponibilidade da SEFAZ-MS. */
export const SEFAZMS_STATUS_URL = 'https://disponibilidade.sefaz.ms.gov.br/';

/** Leitura mais velha que isto fica de fora: três rodadas de 5 minutos. */
export const SEFAZMS_MAX_AGE_MS = 15 * 60_000;

const brasiliaTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * Fonte de status da página oficial de disponibilidade da SEFAZ-MS, que consulta
 * o webservice de status de cada documento de MS a cada minuto. Só responde pelos
 * serviços em que o autorizador de MS no catálogo é a própria SEFAZ-MS: um
 * documento de MS autorizado pelo SVRS (o MDF-e, o DC-e) fica com a fonte dele.
 * Uma requisição por rodada, sem novas tentativas; leitura velha fica de fora.
 */
export class SefazMsCollector {
  public readonly name = 'sefazms';
  private readonly parser = new SefazMsParser();

  constructor(
    private readonly fetcher: SefazMsFetcher,
    private readonly catalog = new Catalog(),
    private readonly now: () => number = () => Date.now(),
    private readonly maxAgeMs = SEFAZMS_MAX_AGE_MS,
    private readonly url = SEFAZMS_STATUS_URL
  ) {}

  public supportedDocuments(): DocumentType[] {
    return [...new Set(Object.values(SEFAZMS_MODELS))];
  }

  /** Os serviços de MS com autorizador próprio nos documentos que a página publica. */
  public expectedServices(): number {
    return this.entries().length;
  }

  public async collect(): Promise<CollectedStatus[]> {
    const statuses = this.parser.parse(await this.fetcher(this.url));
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
