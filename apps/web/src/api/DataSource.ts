import type { ExpandedHistoryPoint } from '@monitor-sefaz/contracts/lite';
import type {
  ClassTribFileDTO,
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryResponseDTO,
  BrazilLatencyDTO,
  IncidentArchiveDTO,
  MaintenanceFileDTO,
  NewsFileDTO,
  NfseFileDTO,
  NfseMunicipalitiesFileDTO,
  MonthlyReportsFileDTO,
  StatusSnapshotDTO,
  TechnicalNotesFileDTO,
  UptimeDailyDTO,
} from '@monitor-sefaz/contracts';

/**
 * Mapa `id do serviço` → série de um ponto por hora. O `state` do ponto é a leitura do
 * instante, e dele sai a disponibilidade; o `worstState`, o pior da hora, é o dos gráficos.
 */
export type HistorySeries = Record<string, ExpandedHistoryPoint[]>;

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
  getHistory(id: string, period: HistoryPeriod): Promise<HistoryResponseDTO>;
  /** Todas as séries de uma vez (para os sparklines dos cards). */
  getHistorySeries(): Promise<HistorySeries>;
  /** Notas Técnicas publicadas no portal (conteúdo estático versionado). */
  getTechnicalNotes(): Promise<TechnicalNotesFileDTO>;
  /** Estado de cada operação de cada autorizador (o details.json da coleta). */
  getDetails(): Promise<DetailSnapshotDTO>;
  /** Feed da aba de notícias (o news.json que o Actions gera). */
  getNews(): Promise<NewsFileDTO>;
  /** A tabela de cClassTrib e as mudanças dela (o cclasstrib.json); null sem leitura. */
  getClassTrib(): Promise<ClassTribFileDTO | null>;
  /** Disponibilidade por dia (o uptime-daily.json da coleta), para o relatório mensal. */
  getUptimeDaily(): Promise<UptimeDailyDTO>;
  /** Arquivo de ocorrências de 90 dias (o incidents.json da coleta). */
  getIncidentArchive(): Promise<IncidentArchiveDTO>;
  /** Latência medida de São Paulo (o brazil-latency.json da coleta); null sem medida. */
  getBrazilLatency(): Promise<BrazilLatencyDTO | null>;
  /** As APIs da NFS-e Nacional (o nfse.json da coleta); null sem medida. */
  getNfse(): Promise<NfseFileDTO | null>;
  /** A adesão dos municípios à NFS-e (nfse-municipalities.json); null sem arquivo. */
  getNfseMunicipalities(): Promise<NfseMunicipalitiesFileDTO | null>;
  /** Os relatórios fixos dos meses fechados (monthly-reports.json); null sem arquivo. */
  getMonthlyReports(): Promise<MonthlyReportsFileDTO | null>;
  /** As paradas que o SVRS anuncia (o maintenance.json da coleta); null sem leitura. */
  getMaintenance(): Promise<MaintenanceFileDTO | null>;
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

/**
 * Baixa e lê um JSON. Com `timeoutMs`, desiste (e lança) quando a resposta
 * inteira não chega nesse prazo: um servidor que aceita a conexão e não responde
 * deixaria a tela esperando para sempre.
 */
export async function fetchJson(url: string, timeoutMs?: number): Promise<unknown> {
  const abort = timeoutMs === undefined ? null : new AbortController();
  const timer = abort ? setTimeout(() => abort.abort(), timeoutMs) : undefined;
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      ...(abort ? { signal: abort.signal } : {}),
    });
    if (!response.ok) {
      throw new HttpError(`Falha ao buscar ${url}: HTTP ${response.status}`, response.status);
    }
    return await response.json();
  } catch (err) {
    if (abort?.signal.aborted) {
      throw new Error(`Sem resposta de ${url} em ${timeoutMs} ms`, { cause: err });
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** O servidor respondeu que o arquivo não existe (404), e não que algo falhou. */
export function isNotFound(err: unknown): boolean {
  return err instanceof HttpError && err.status === 404;
}
