import { asCompactHistory } from '../lib/compactHistoryShape.js';
import { asStatusSnapshot } from '../lib/homeShapes.js';
import { loadSchemas } from './loadSchemas.js';
import type {
  ClassTribFileDTO,
  CompactHistoryDTO,
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryResponseDTO,
  NewsFileDTO,
  StatusSnapshotDTO,
  TechnicalNotesFileDTO,
  BrazilLatencyDTO,
  IncidentArchiveDTO,
  MaintenanceFileDTO,
  UptimeDailyDTO,
  NfseFileDTO,
  NfseMunicipalitiesFileDTO,
  MonthlyReportsFileDTO,
} from '@monitor-sefaz/contracts';
import {
  expandAllSeries,
  expandCompactHistory,
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  emptyUptimeDaily,
  emptyIncidentArchive,
} from '@monitor-sefaz/contracts/lite';
import {
  EMPTY_DETAILS,
  EMPTY_NEWS,
  fetchJson,
  isNotFound,
  type DataSource,
  type HistorySeries,
  type StatusFilters,
} from './DataSource.js';

/**
 * Fonte ao vivo: consome a API REST (servidor Fastify self-host ou Cloudflare
 * Worker). Confere o formato de toda resposta: status e resumo sem o Zod (são
 * os da home), o resto com os schemas de contracts, carregados sob demanda.
 */
/**
 * Quanto tempo o blob `/history` já lido vale na memória. O Worker o serve com
 * `Cache-Control: max-age=60` e o KV só muda a cada coleta (5 min): reler antes
 * disso só repetiria o parse.
 */
export const HISTORY_BLOB_TTL_MS = 60_000;

/**
 * Prazo de uma leitura ao vivo. Passado ele, a chamada falha e o modo híbrido
 * usa o arquivo estático.
 */
export const LIVE_TIMEOUT_MS = 7_000;
/** O histórico tem ~260 KB: um prazo curto o cortaria numa conexão lenta que ia chegar. */
export const LIVE_HISTORY_TIMEOUT_MS = 20_000;

export class ApiDataSource implements DataSource {
  /** O último blob `/history` pedido (a promise, para pedidos simultâneos dividirem a mesma). */
  private historyBlob: { readonly at: number; readonly value: Promise<CompactHistoryDTO> } | null =
    null;
  /** Vira `false` quando a API responde 404 em `/history`: a API self-host não tem a rota. */
  private historyBlobAvailable = true;

  constructor(
    private readonly baseUrl: string,
    private readonly now: () => number = Date.now
  ) {}

  public async getStatus(filters: StatusFilters = {}): Promise<StatusSnapshotDTO> {
    const params = new URLSearchParams({ env: 'production' });
    if (filters.document) params.set('document', filters.document);
    if (filters.uf) params.set('uf', filters.uf);
    // Parse ESTRITO (lança) de propósito: no modo híbrido esta é a fonte ao
    // vivo, e o HybridDataSource depende do throw para cair no estático. Usar o
    // parse tolerante aqui (que devolve {services:[]} sem lançar) neutralizaria
    // o fallback. A resiliência por-item fica só no StaticDataSource, que é o
    // último recurso e não tem para onde cair.
    return asStatusSnapshot(
      await fetchJson(`${this.baseUrl}/api/v1/status?${params.toString()}`, LIVE_TIMEOUT_MS)
    );
  }

  /**
   * A série de um serviço, para o painel de detalhe.
   *
   * Sai do mesmo blob compacto dos sparklines, expandido aqui no navegador na
   * cadência da coleta. Antes vinha da rota `/services/:id/history` do Worker,
   * que fazia `JSON.parse` do histórico inteiro (~260 KB) a cada painel aberto:
   * no plano Workers Free, com 10 ms de CPU por requisição, era a rota que ainda
   * podia estourar o limite. Só a API self-host, que não tem `/history`, ainda é
   * consultada pela rota por serviço.
   */
  public async getHistory(id: string, period: HistoryPeriod): Promise<HistoryResponseDTO> {
    if (this.historyBlobAvailable) {
      try {
        const history = await this.compactHistory();
        const toMs = Date.parse(history.updatedAt);
        const points = expandCompactHistory(history, id, {
          fromMs: toMs - PERIOD_MS[period],
          toMs,
        });
        return { id, period, points };
      } catch (err) {
        if (!isNotFound(err)) throw err;
        this.historyBlobAvailable = false;
      }
    }
    return (await loadSchemas()).historyResponseSchema.parse(
      await fetchJson(
        `${this.baseUrl}/api/v1/services/${encodeURIComponent(id)}/history?period=${period}`,
        LIVE_TIMEOUT_MS
      )
    );
  }

  /**
   * Todas as séries de uma vez, para os sparklines dos cards.
   *
   * Vem do blob compacto do Worker (`/history`, acumulado no KV pelo cron).
   * Expandimos na resolução GROSSA de 1h de propósito: são mais de 150 séries, e
   * a um ponto a cada 5 minutos isso daria mais de 130 mil pontos só para desenhar
   * sparklines de poucos pixels. O painel de detalhe pede a série fina à parte.
   */
  public async getHistorySeries(): Promise<HistorySeries> {
    const history = await this.compactHistory();
    return expandAllSeries(history, { stepMs: LATENCY_BUCKET_MS, worstState: true });
  }

  /**
   * O blob compacto de `/history`, validado. Dentro de `HISTORY_BLOB_TTL_MS`
   * devolve o mesmo, para os sparklines e os painéis não baixarem e validarem
   * os ~260 KB de novo; uma falha não fica guardada.
   */
  private compactHistory(): Promise<CompactHistoryDTO> {
    const now = this.now();
    if (this.historyBlob && now - this.historyBlob.at < HISTORY_BLOB_TTL_MS) {
      return this.historyBlob.value;
    }
    const value = fetchJson(`${this.baseUrl}/api/v1/history`, LIVE_HISTORY_TIMEOUT_MS).then(
      asCompactHistory
    );
    const entry = { at: now, value };
    this.historyBlob = entry;
    value.catch(() => {
      if (this.historyBlob === entry) this.historyBlob = null;
    });
    return value;
  }

  /**
   * Como as séries: a API/Worker não serve as Notas Técnicas (é conteúdo estático
   * versionado). No modo híbrido o `HybridDataSource` delega isto ao estático;
   * aqui retornamos vazio para o modo self-host puro.
   */
  public async getTechnicalNotes(): Promise<TechnicalNotesFileDTO> {
    return { updatedAt: new Date(0).toISOString(), notes: [] };
  }

  /**
   * A API/Worker também não serve o detalhe: o details.json sai só da coleta do
   * Actions. No modo híbrido quem responde é o estático.
   */
  public async getDetails(): Promise<DetailSnapshotDTO> {
    return EMPTY_DETAILS;
  }

  /** O feed de notícias também só sai do Actions (news.json no Pages). */
  public async getNews(): Promise<NewsFileDTO> {
    return EMPTY_NEWS;
  }

  /** A tabela de cClassTrib idem (cclasstrib.json no Pages). */
  public async getClassTrib(): Promise<ClassTribFileDTO | null> {
    return null;
  }

  /** A disponibilidade por dia também só sai do Actions (uptime-daily.json no Pages). */
  public async getUptimeDaily(): Promise<UptimeDailyDTO> {
    return emptyUptimeDaily();
  }

  /** O arquivo de ocorrências idem (incidents.json no Pages). */
  public async getIncidentArchive(): Promise<IncidentArchiveDTO> {
    return emptyIncidentArchive();
  }

  /** A latência de São Paulo idem (brazil-latency.json no Pages). */
  public async getBrazilLatency(): Promise<BrazilLatencyDTO | null> {
    return null;
  }

  /** A NFS-e Nacional idem (nfse.json no Pages). */
  public async getNfse(): Promise<NfseFileDTO | null> {
    return null;
  }

  /** As paradas anunciadas idem (maintenance.json no Pages). */
  public async getMaintenance(): Promise<MaintenanceFileDTO | null> {
    return null;
  }

  /** A lista de municípios da NFS-e idem (nfse-municipalities.json no Pages). */
  public async getNfseMunicipalities(): Promise<NfseMunicipalitiesFileDTO | null> {
    return null;
  }

  /** Os relatórios mensais idem (monthly-reports.json no Pages). */
  public async getMonthlyReports(): Promise<MonthlyReportsFileDTO | null> {
    return null;
  }
}
