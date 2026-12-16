import { asCompactHistory } from '../lib/compactHistoryShape.js';
import type {
  IncidentArchiveDTO,
  UptimeDailyDTO,
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryResponseDTO,
  NewsFileDTO,
  StatusSnapshotDTO,
  SummaryDTO,
  TechnicalNotesFileDTO,
  BrazilLatencyDTO,
  NfseFileDTO,
  MonthlyReportsFileDTO,
} from '@monitor-sefaz/contracts';
import {
  expandAllSeries,
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  emptyUptimeDaily,
  emptyIncidentArchive,
} from '@monitor-sefaz/contracts/lite';
import { asSummary, asTechnicalNotes } from '../lib/homeShapes.js';
import { loadSchemas } from './loadSchemas.js';
import {
  EMPTY_DETAILS,
  EMPTY_NEWS,
  fetchJson,
  parseStatusSnapshot,
  type DataSource,
  type HistorySeries,
  type StatusFilters,
} from './DataSource.js';

/**
 * Fonte estática: lê os JSONs versionados (gerados pelo GitHub Actions) sob
 * `${base}data/`. Não requer backend: viabiliza o deploy 100% estático no
 * GitHub Pages. O recorte por período do histórico é feito no cliente.
 */
export class StaticDataSource implements DataSource {
  constructor(private readonly base: string) {}

  public async getStatus(filters: StatusFilters = {}): Promise<StatusSnapshotDTO> {
    const snapshot = parseStatusSnapshot(
      await fetchJson(`${this.base}data/status.json`),
      'estático'
    );
    if (!filters.document && !filters.uf) {
      return snapshot;
    }
    return {
      ...snapshot,
      services: snapshot.services
        .filter((s) => (filters.document ? s.document === filters.document : true))
        .filter((s) => (filters.uf ? s.uf === filters.uf.toUpperCase() : true)),
    };
  }

  public async getSummary(): Promise<SummaryDTO> {
    return asSummary(await fetchJson(`${this.base}data/summary.json`));
  }

  public async getHistory(id: string, period: HistoryPeriod): Promise<HistoryResponseDTO> {
    const file = (await loadSchemas()).historyFileSchema.parse(
      await fetchJson(`${this.base}data/history.json`)
    );
    const all = file.series[id] ?? [];
    const cutoff = Date.parse(file.updatedAt) - PERIOD_MS[period];
    const points = all.filter((p) => Date.parse(p.timestamp) >= cutoff);
    return { id, period, points };
  }

  public async getHistorySeries(): Promise<HistorySeries> {
    // Os minigráficos e a disponibilidade usam a versão compacta (72h, latência
    // por hora), bem menor que o history.json ponto a ponto; é a mesma
    // resolução que o Worker entrega no modo ao vivo. Sem ela (coleta antiga),
    // cai no arquivo completo.
    try {
      const compact = asCompactHistory(await fetchJson(`${this.base}data/history-compact.json`));
      return expandAllSeries(compact, { stepMs: LATENCY_BUCKET_MS });
    } catch {
      const file = (await loadSchemas()).historyFileSchema.parse(
        await fetchJson(`${this.base}data/history.json`)
      );
      return file.series;
    }
  }

  public async getTechnicalNotes(): Promise<TechnicalNotesFileDTO> {
    // Tolerante: o technical-notes.json só existe depois que a coleta de NTs
    // roda com sucesso. Se faltar (404) ou vier inválido, devolve vazio em vez
    // de derrubar o dashboard, a seção simplesmente não aparece.
    try {
      return asTechnicalNotes(await fetchJson(`${this.base}data/technical-notes.json`));
    } catch {
      return { updatedAt: new Date(0).toISOString(), notes: [] };
    }
  }

  public async getDetails(): Promise<DetailSnapshotDTO> {
    // Tolerante como as Notas Técnicas: o details.json só existe depois da
    // primeira coleta com a camada de detalhe. Faltando ou inválido, o painel
    // mostra só o cabeçalho.
    try {
      return (await loadSchemas()).detailSnapshotSchema.parse(
        await fetchJson(`${this.base}data/details.json`)
      );
    } catch {
      return EMPTY_DETAILS;
    }
  }

  public async getNews(): Promise<NewsFileDTO> {
    // Tolerante: o news.json só existe depois da primeira rodada do feed. Sem
    // ele, a aba de notícias avisa que ainda não há publicações.
    try {
      return (await loadSchemas()).newsFileSchema.parse(
        await fetchJson(`${this.base}data/news.json`)
      );
    } catch {
      return EMPTY_NEWS;
    }
  }

  public async getUptimeDaily(): Promise<UptimeDailyDTO> {
    // Tolerante: o arquivo só existe depois da primeira coleta que o grava.
    // Sem ele, o relatório mensal não aparece.
    try {
      return (await loadSchemas()).uptimeDailySchema.parse(
        await fetchJson(`${this.base}data/uptime-daily.json`)
      );
    } catch {
      return emptyUptimeDaily();
    }
  }

  public async getIncidentArchive(): Promise<IncidentArchiveDTO> {
    // Tolerante como o uptime-daily.json: sem o arquivo, a aba mostra que ainda não há registro.
    try {
      return (await loadSchemas()).incidentArchiveSchema.parse(
        await fetchJson(`${this.base}data/incidents.json`)
      );
    } catch {
      return emptyIncidentArchive();
    }
  }

  public async getBrazilLatency(): Promise<BrazilLatencyDTO | null> {
    // Tolerante: o arquivo só existe quando o Worker de São Paulo respondeu.
    try {
      return (await loadSchemas()).brazilLatencySchema.parse(
        await fetchJson(`${this.base}data/brazil-latency.json`)
      );
    } catch {
      return null;
    }
  }

  public async getMonthlyReports(): Promise<MonthlyReportsFileDTO | null> {
    // Tolerante: o arquivo só existe depois do primeiro mês fechado com a coleta.
    try {
      return (await loadSchemas()).monthlyReportsFileSchema.parse(
        await fetchJson(`${this.base}data/monthly-reports.json`)
      );
    } catch {
      return null;
    }
  }

  public async getNfse(): Promise<NfseFileDTO | null> {
    // Tolerante: o arquivo só existe depois da primeira coleta que mediu a NFS-e.
    try {
      return (await loadSchemas()).nfseFileSchema.parse(
        await fetchJson(`${this.base}data/nfse.json`)
      );
    } catch {
      return null;
    }
  }
}
