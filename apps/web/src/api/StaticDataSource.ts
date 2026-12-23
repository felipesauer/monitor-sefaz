import { asCompactHistory } from '../lib/compactHistoryShape.js';
import type {
  ClassTribFileDTO,
  IncidentArchiveDTO,
  MaintenanceFileDTO,
  UptimeDailyDTO,
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryResponseDTO,
  NewsFileDTO,
  StatusSnapshotDTO,
  TechnicalNotesFileDTO,
  BrazilLatencyDTO,
  NfseFileDTO,
  NfseMunicipalitiesFileDTO,
  MonthlyReportsFileDTO,
} from '@monitor-sefaz/contracts';
import {
  expandAllSeries,
  LATENCY_BUCKET_MS,
  PERIOD_MS,
  emptyUptimeDaily,
  emptyIncidentArchive,
} from '@monitor-sefaz/contracts/lite';
import {
  asIncidentArchive,
  asMaintenance,
  asTechnicalNotes,
  readStatusSnapshot,
} from '../lib/homeShapes.js';
import { loadSchemas } from './loadSchemas.js';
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
 * Fonte estática: lê os JSONs versionados (gerados pelo GitHub Actions) sob
 * `${base}data/`. Não requer backend: viabiliza o deploy 100% estático no
 * GitHub Pages. O recorte por período do histórico é feito no cliente.
 */
export class StaticDataSource implements DataSource {
  constructor(private readonly base: string) {}

  public async getStatus(filters: StatusFilters = {}): Promise<StatusSnapshotDTO> {
    // Um serviço fora do formato é descartado; o arquivo inteiro fora do formato é
    // erro. Antes virava um status vazio com a hora de agora, como se fosse leitura.
    const snapshot = readStatusSnapshot(await fetchJson(`${this.base}data/status.json`));
    if (!snapshot) throw new Error('status.json em formato inesperado');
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
      return expandAllSeries(compact, { stepMs: LATENCY_BUCKET_MS, worstState: true });
    } catch {
      const file = (await loadSchemas()).historyFileSchema.parse(
        await fetchJson(`${this.base}data/history.json`)
      );
      return file.series;
    }
  }

  public getTechnicalNotes(): Promise<TechnicalNotesFileDTO> {
    return this.optional(
      'technical-notes.json',
      { updatedAt: new Date(0).toISOString(), notes: [] },
      async (raw) => asTechnicalNotes(raw)
    );
  }

  public getDetails(): Promise<DetailSnapshotDTO> {
    return this.optional('details.json', EMPTY_DETAILS, async (raw) =>
      (await loadSchemas()).detailSnapshotSchema.parse(raw)
    );
  }

  public getNews(): Promise<NewsFileDTO> {
    return this.optional('news.json', EMPTY_NEWS, async (raw) =>
      (await loadSchemas()).newsFileSchema.parse(raw)
    );
  }

  public getClassTrib(): Promise<ClassTribFileDTO | null> {
    return this.optional('cclasstrib.json', null, async (raw) =>
      (await loadSchemas()).classTribFileSchema.parse(raw)
    );
  }

  public getUptimeDaily(): Promise<UptimeDailyDTO> {
    return this.optional('uptime-daily.json', emptyUptimeDaily(), async (raw) =>
      (await loadSchemas()).uptimeDailySchema.parse(raw)
    );
  }

  public getIncidentArchive(): Promise<IncidentArchiveDTO> {
    return this.optional('incidents.json', emptyIncidentArchive(), async (raw) =>
      asIncidentArchive(raw)
    );
  }

  public getBrazilLatency(): Promise<BrazilLatencyDTO | null> {
    return this.optional('brazil-latency.json', null, async (raw) =>
      (await loadSchemas()).brazilLatencySchema.parse(raw)
    );
  }

  public getMonthlyReports(): Promise<MonthlyReportsFileDTO | null> {
    return this.optional('monthly-reports.json', null, async (raw) =>
      (await loadSchemas()).monthlyReportsFileSchema.parse(raw)
    );
  }

  public getNfse(): Promise<NfseFileDTO | null> {
    return this.optional('nfse.json', null, async (raw) =>
      (await loadSchemas()).nfseFileSchema.parse(raw)
    );
  }

  public getMaintenance(): Promise<MaintenanceFileDTO | null> {
    return this.optional('maintenance.json', null, async (raw) => asMaintenance(raw));
  }

  public getNfseMunicipalities(): Promise<NfseMunicipalitiesFileDTO | null> {
    return this.optional('nfse-municipalities.json', null, async (raw) =>
      (await loadSchemas()).nfseMunicipalitiesFileSchema.parse(raw)
    );
  }

  /**
   * Um arquivo que pode ainda não existir: a coleta só o grava depois da primeira
   * rodada que o produz. Só o 404 devolve `missing`. Qualquer outra falha (rede,
   * 5xx, formato errado) lança, para a página dizer que não conseguiu ler em vez
   * de mostrar "0 ocorrências".
   */
  private async optional<T>(
    file: string,
    missing: T,
    parse: (raw: unknown) => Promise<T>
  ): Promise<T> {
    let raw: unknown;
    try {
      raw = await fetchJson(`${this.base}data/${file}`);
    } catch (err) {
      if (isNotFound(err)) return missing;
      throw err;
    }
    return parse(raw);
  }
}
