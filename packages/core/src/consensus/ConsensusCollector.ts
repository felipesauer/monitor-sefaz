import { Catalog, Environment, DEFAULT_MIN_COVERAGE_RATIO } from '@monitor-sefaz/catalog';
import {
  AvailabilityCollector,
  type CollectedStatus,
} from '../availability/AvailabilityCollector.js';
import { HttpAvailabilityProvider } from '../availability/AvailabilityProvider.js';
import { IntegraNotasCollector } from '../integranotas/IntegraNotasCollector.js';
import { createHttpIntegraNotasFetcher } from '../integranotas/httpFetcher.js';
import { SefaPrCollector } from '../sefapr/SefaPrCollector.js';
import { withSefaPrBreaker, type SefaPrBreakerStore } from '../sefapr/circuitBreaker.js';
import { createHttpSefaPrFetcher } from '../sefapr/httpFetcher.js';
import { SefazMsCollector, type SefazMsReadingStore } from '../sefazms/SefazMsCollector.js';
import { createHttpSefazMsFetcher } from '../sefazms/httpFetcher.js';
import { SvrsCollector } from '../svrs/SvrsCollector.js';
import { SvrsProvider } from '../svrs/SvrsProvider.js';
import { reasonOf } from '../domain/readError.js';
import { ServiceState } from '../domain/types.js';
import { createHttpSvrsFetcher } from '../svrs/httpFetcher.js';
import type { StatusCollectorLike } from '../integranotas/HybridCollector.js';
import { recordingSvrsFetcher, type PageLog } from '../detail/DetailCollector.js';

/** Uma fonte do consenso e se ela é OFICIAL (tem precedência de estado). */
export interface ConsensusSource {
  readonly collector: StatusCollectorLike;
  /** Oficial (SVRS/Receita) vence o estado; não-oficial só preenche lacunas. */
  readonly official: boolean;
  /** Rótulo para logs/diagnóstico. */
  readonly name: string;
}

/**
 * Saúde de uma fonte numa coleta: quanto ela cobriu e se está `degraded`
 * (indício de drift do portal). `expected` são os serviços do catálogo nos
 * documentos que a fonte declara cobrir (`supportedDocuments`), ou o catálogo
 * inteiro quando ela não declara. Assim um documento que só parte das fontes
 * publica não puxa as demais para baixo do piso. Não é a fração ideal exata da
 * fonte (o SVRS, por exemplo, só publica as UFs que ele autoriza): o sinal que
 * importa é uma fonte que costuma trazer a maior parte despencar para quase nada.
 * Uma leitura em `ERROR` não conta em `collected`: a fonte não soube dizer o
 * estado, que é o que acontece quando o portal muda de formato.
 */
export interface SourceHealth {
  readonly source: string;
  readonly official: boolean;
  readonly collected: number;
  readonly expected: number;
  readonly coverage: number;
  readonly degraded: boolean;
  /** O que a fonte não conseguiu ler na rodada: "NFe, CTe: timeout", ou só o motivo se foi tudo. */
  readonly error?: string;
}

/** Resultado do consenso com o diagnóstico por fonte anexado. */
export interface ConsensusResult {
  readonly services: CollectedStatus[];
  readonly sources: SourceHealth[];
}

/**
 * Coletor MULTI-FONTE com PRECEDÊNCIA OFICIAL.
 *
 * Substitui o `HybridCollector` (que era failover A→B) por um cruzamento real:
 * coleta todas as fontes em paralelo e, por serviço (`document:uf`), aplica:
 *
 * 1. A primeira fonte OFICIAL (na ordem dada) que reporta o serviço define o
 *    `state`/`cStat`/`source`: é a verdade-fonte.
 * 2. Fontes não-oficiais só PREENCHEM serviços que nenhuma oficial cobre (o
 *    IntegraNotas, mais completo, completa as UFs que o SVRS/Receita não listam).
 *    Uma leitura em `ERROR` (sem dados) não vence uma leitura conhecida de outra
 *    fonte: só fica quando ninguém mais sabe o estado.
 * 3. A `latencyMs` da fonte vencedora é mantida; se ela for 0 (o SVRS não publica
 *    latência de rede), HERDA a latência de outra fonte que mediu o mesmo serviço,
 *    para não regredir a métrica de latência exibida.
 *
 * Uma fonte que lança/zera não derruba as demais (`allSettled`).
 */
export class ConsensusCollector implements StatusCollectorLike {
  public readonly name = 'consensus';

  constructor(
    private readonly sources: ConsensusSource[],
    private readonly catalog = new Catalog(),
    /** Piso de cobertura por fonte abaixo do qual ela é marcada `degraded`. */
    private readonly minCoverageRatio = DEFAULT_MIN_COVERAGE_RATIO
  ) {}

  /**
   * Consenso padrão para Node, em ordem de precedência:
   * SVRS (oficial) → página oficial da Receita (oficial) → SEFA-PR (oficial, só os
   * autorizadores próprios do BP-e e da NF3e) → SEFAZ-MS (oficial, só os documentos
   * de MS com autorizador próprio) → IntegraNotas (terceiro, mais completo). O mesmo
   * motor serve a API e o collector (Actions).
   */
  public static createForNode(
    catalog = new Catalog(),
    minCoverageRatio = DEFAULT_MIN_COVERAGE_RATIO,
    /**
     * Quando dado, guarda as páginas do SVRS e da Receita baixadas na rodada, para
     * a camada de detalhe (`DetailCollector`) lê-las sem baixar de novo.
     */
    pages?: PageLog,
    /** Onde o disjuntor da SEFA-PR lembra da última rodada; sem ele, na memória. */
    sefaPrBreaker?: SefaPrBreakerStore,
    /** Onde fica a última leitura da SEFAZ-MS; sem ele, na memória. */
    sefazMsReading?: SefazMsReadingStore
  ): ConsensusCollector {
    const svrsFetcher = pages
      ? recordingSvrsFetcher(createHttpSvrsFetcher(), pages)
      : createHttpSvrsFetcher();
    const availability = pages
      ? new HttpAvailabilityProvider(undefined, undefined, undefined, (url, html) =>
          pages.set(url, html)
        )
      : new HttpAvailabilityProvider();
    return new ConsensusCollector(
      [
        {
          name: 'svrs',
          official: true,
          collector: new SvrsCollector(new SvrsProvider(svrsFetcher), catalog),
        },
        {
          name: 'availability',
          official: true,
          collector: new AvailabilityCollector(availability, catalog),
        },
        {
          name: 'sefapr',
          official: true,
          collector: SefaPrCollector.create(
            withSefaPrBreaker(createHttpSefaPrFetcher(), sefaPrBreaker),
            catalog
          ),
        },
        {
          name: 'sefazms',
          official: true,
          collector: new SefazMsCollector(
            createHttpSefazMsFetcher(),
            catalog,
            undefined,
            undefined,
            undefined,
            sefazMsReading
          ),
        },
        {
          name: 'integranotas',
          official: false,
          collector: IntegraNotasCollector.create(createHttpIntegraNotasFetcher(), catalog),
        },
      ],
      catalog,
      minCoverageRatio
    );
  }

  public async collect(): Promise<CollectedStatus[]> {
    const { services } = await this.collectWithDiagnostics();
    return services;
  }

  /**
   * Como `collect()`, mas também devolve a saúde por fonte (cobertura + `degraded`),
   * o sinal de drift do portal. A API usa `collect()`; o collector e o
   * `drift-check`, que querem o diagnóstico (o `summary.json`), chamam este método.
   */
  public async collectWithDiagnostics(): Promise<ConsensusResult> {
    const settled = await Promise.allSettled(this.sources.map((s) => s.collector.collect()));
    const results = settled.map((r, i) => ({
      source: this.sources[i]!,
      statuses: r.status === 'fulfilled' ? r.value : [],
      error:
        r.status === 'fulfilled' ? this.sources[i]!.collector.lastError?.() : reasonOf(r.reason),
    }));

    const sourceHealth: SourceHealth[] = results.map(({ source, statuses, error }) => {
      const expected = this.expectedFor(source.collector);
      const collected = statuses.filter((s) => s.state !== ServiceState.Error).length;
      return {
        source: source.name,
        official: source.official,
        collected,
        expected,
        coverage: expected === 0 ? 0 : Number((collected / expected).toFixed(3)),
        // O piso arredonda para baixo e dá 0 numa fonte de um serviço só: nada
        // coletado é sempre degradação.
        degraded:
          expected > 0 &&
          (collected === 0 || collected < Math.floor(expected * this.minCoverageRatio)),
        ...(error === undefined ? {} : { error }),
      };
    });

    const key = (s: CollectedStatus): string => `${s.document}:${s.uf}`;
    const winners = new Map<string, CollectedStatus>();
    // Latência REAL medida por qualquer fonte (para herança quando a vencedora é 0).
    const measuredLatency = new Map<string, number>();

    // Primeiro passe: registra a melhor latência real conhecida de cada serviço.
    for (const { statuses } of results) {
      for (const s of statuses) {
        if (s.latencyMs > 0 && !measuredLatency.has(key(s))) {
          measuredLatency.set(key(s), s.latencyMs);
        }
      }
    }

    // Precedência: oficiais primeiro (na ordem dada), depois não-oficiais. Dentro
    // de cada grupo, a primeira fonte a reportar um serviço vence; as seguintes
    // não sobrescrevem, a não ser que a leitura que está lá seja `ERROR` e a nova não.
    const ordered = [
      ...results.filter((r) => r.source.official),
      ...results.filter((r) => !r.source.official),
    ];
    for (const { statuses } of ordered) {
      for (const s of statuses) {
        const k = key(s);
        const winner = winners.get(k);
        if (winner && (winner.state !== ServiceState.Error || s.state === ServiceState.Error)) {
          continue; // já decidido por uma fonte de maior precedência
        }
        const latencyMs = s.latencyMs > 0 ? s.latencyMs : (measuredLatency.get(k) ?? 0);
        winners.set(k, latencyMs === s.latencyMs ? s : { ...s, latencyMs });
      }
    }

    return { services: [...winners.values()], sources: sourceHealth };
  }

  /** Serviços de produção nos documentos que a fonte cobre (ou o catálogo inteiro). */
  private expectedFor(collector: StatusCollectorLike): number {
    const services = collector.expectedServices?.();
    if (services !== undefined) {
      return services;
    }
    const documents = collector.supportedDocuments?.();
    if (!documents) {
      return this.catalog.listAll(Environment.Production).length;
    }
    return [...new Set(documents)].reduce(
      (total, document) => total + this.catalog.list(document, Environment.Production).length,
      0
    );
  }
}
