import { Catalog, Environment, type DocumentType } from '@monitor-sefaz/catalog';
import { stateToCStat } from '../domain/cstat.js';
import { readError } from '../domain/readError.js';
import type { CollectedStatus } from '../availability/AvailabilityCollector.js';
import { IntegraNotasProvider, type IntegraNotasFetcher } from './IntegraNotasProvider.js';

/**
 * Coleta o status dos documentos POR UF a partir da API JSON do IntegraNotas.
 *
 * Vantagem sobre o scraping da página oficial: medição real por estado (não
 * derivada de autorizador) e cobertura nativa de MDF-e/DC-e. O autorizador de
 * cada UF ainda vem do `Catalog` (só para exibição). A `latencyMs` é a latência
 * de REDE do fetch (medida pelo provider), não o tMed grosseiro da SEFAZ.
 */
export class IntegraNotasCollector {
  public readonly name = 'integranotas';
  private error?: string;

  constructor(
    private readonly provider: IntegraNotasProvider,
    private readonly catalog = new Catalog()
  ) {}

  public static create(
    fetcher: IntegraNotasFetcher,
    catalog = new Catalog()
  ): IntegraNotasCollector {
    return new IntegraNotasCollector(new IntegraNotasProvider(fetcher), catalog);
  }

  /** Documentos que a API do IntegraNotas publica. */
  public supportedDocuments(): DocumentType[] {
    return this.provider.supportedDocuments();
  }

  /** O que a última coleta não conseguiu ler, e por quê. */
  public lastError(): string | undefined {
    return this.error;
  }

  public async collect(): Promise<CollectedStatus[]> {
    const out: CollectedStatus[] = [];

    // Em paralelo, como nas fontes oficiais: uma API lenta não soma minutos à rodada.
    const documents = this.provider.supportedDocuments();
    const fetched = await Promise.allSettled(documents.map((d) => this.provider.fetch(d)));
    this.error = readError(documents, fetched);

    for (const [i, document] of documents.entries()) {
      const result = fetched[i];
      if (result?.status !== 'fulfilled') continue; // documento que falha não derruba os demais
      const { rows, fetchLatencyMs } = result.value;
      for (const row of rows) {
        const entry = this.catalog.resolve(document, row.uf, Environment.Production);
        out.push({
          document,
          uf: row.uf,
          authorizer: entry?.authorizer ?? row.uf,
          state: row.state,
          cStat: stateToCStat(row.state),
          // Latência de REDE real do fetch ao IntegraNotas (uma medição por
          // documento, compartilhada pelas UFs daquele documento). NÃO usamos o
          // tMed da SEFAZ aqui: é tempo médio em segundos inteiros (0/1/6s),
          // grosseiro demais para ser exibido como latência.
          latencyMs: fetchLatencyMs,
          source: 'integranotas',
        });
      }
    }

    return out;
  }

  /** Quantos documentos retornaram ao menos uma linha (para o fallback decidir). */
  public async collectWithCount(): Promise<{ statuses: CollectedStatus[]; documents: number }> {
    const statuses = await this.collect();
    const docs = new Set(statuses.map((s) => s.document as DocumentType));
    return { statuses, documents: docs.size };
  }
}
