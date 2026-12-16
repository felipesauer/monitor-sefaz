import { readStatusSnapshot } from '../lib/homeShapes.js';
import type {
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryPointDTO,
  HistoryResponseDTO,
  BrazilLatencyDTO,
  IncidentArchiveDTO,
  NewsFileDTO,
  NfseFileDTO,
  MonthlyReportsFileDTO,
  StatusSnapshotDTO,
  SummaryDTO,
  TechnicalNotesFileDTO,
  UptimeDailyDTO,
} from '@monitor-sefaz/contracts';

/** Mapa `id do serviço` → série de pontos, usado para os sparklines dos cards. */
export type HistorySeries = Record<string, HistoryPointDTO[]>;

/** Filtros opcionais aplicados à consulta de status. */
export interface StatusFilters {
  document?: string;
  uf?: string;
}

/**
 * Fonte de dados do dashboard. Abstrai DE ONDE o front lê:
 * - `ApiDataSource`: API/Worker ao vivo (REST com CORS).
 * - `StaticDataSource`: JSONs estáticos versionados (modo GitHub Pages).
 * Assim a SPA roda igual com backend ou 100% estática.
 */
export interface DataSource {
  getStatus(filters?: StatusFilters): Promise<StatusSnapshotDTO>;
  getSummary(): Promise<SummaryDTO>;
  getHistory(id: string, period: HistoryPeriod): Promise<HistoryResponseDTO>;
  /** Todas as séries de uma vez (para os sparklines dos cards). */
  getHistorySeries(): Promise<HistorySeries>;
  /** Notas Técnicas publicadas no portal (conteúdo estático versionado). */
  getTechnicalNotes(): Promise<TechnicalNotesFileDTO>;
  /** Estado de cada operação de cada autorizador (o details.json da coleta). */
  getDetails(): Promise<DetailSnapshotDTO>;
  /** Feed da aba de notícias (o news.json que o Actions gera). */
  getNews(): Promise<NewsFileDTO>;
  /** Disponibilidade por dia (o uptime-daily.json da coleta), para o relatório mensal. */
  getUptimeDaily(): Promise<UptimeDailyDTO>;
  /** Arquivo de ocorrências de 90 dias (o incidents.json da coleta). */
  getIncidentArchive(): Promise<IncidentArchiveDTO>;
  /** Latência medida de São Paulo (o brazil-latency.json da coleta); null sem medida. */
  getBrazilLatency(): Promise<BrazilLatencyDTO | null>;
  /** As APIs da NFS-e Nacional (o nfse.json da coleta); null sem medida. */
  getNfse(): Promise<NfseFileDTO | null>;
  /** Os relatórios fixos dos meses fechados (monthly-reports.json); null sem arquivo. */
  getMonthlyReports(): Promise<MonthlyReportsFileDTO | null>;
}

/** Snapshot de detalhe vazio: a seção do painel simplesmente não aparece. */
export const EMPTY_DETAILS: DetailSnapshotDTO = {
  generatedAt: new Date(0).toISOString(),
  authorizers: [],
};

/** Feed vazio: a aba de notícias mostra o aviso de que ainda não há publicações. */
export const EMPTY_NEWS: NewsFileDTO = {
  updatedAt: new Date(0).toISOString(),
  items: [],
};

/** Resposta HTTP fora do 2xx; guarda o status para quem precisa distinguir um 404. */
export class HttpError extends Error {
  constructor(
    message: string,
    public readonly status: number
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    throw new HttpError(`Falha ao buscar ${url}: HTTP ${response.status}`, response.status);
  }
  return response.json();
}

/**
 * Valida um snapshot de status de forma resiliente em duas camadas:
 * 1. services inválidos individualmente são descartados (schema tolerante);
 * 2. se a estrutura toda for inválida (ex.: `services` não é array), em vez de
 *    lançar e apagar o dashboard, loga e devolve um snapshot vazio: a UI mostra
 *    o estado "sem serviços" em vez de uma tela de erro.
 */
export function parseStatusSnapshot(data: unknown, source: string): StatusSnapshotDTO {
  const snapshot = readStatusSnapshot(data);
  if (snapshot) {
    return snapshot;
  }
  console.warn(`Snapshot de status inválido (${source}); exibindo vazio.`);
  return { environment: 'production', generatedAt: new Date().toISOString(), services: [] };
}
