import type {
  ClassTribFileDTO,
  DetailSnapshotDTO,
  HistoryPeriod,
  HistoryResponseDTO,
  NewsFileDTO,
  StatusSnapshotDTO,
  TechnicalNotesFileDTO,
  UptimeDailyDTO,
  IncidentArchiveDTO,
  MaintenanceFileDTO,
  BrazilLatencyDTO,
  NfseFileDTO,
  NfseMunicipalitiesFileDTO,
  MonthlyReportsFileDTO,
} from '@monitor-sefaz/contracts';
import type { HistoryPointDTO } from '@monitor-sefaz/contracts';
import type { DataSource, HistorySeries, StatusFilters } from './DataSource.js';

/**
 * Junta a série estática com a ao vivo, sem escolher entre as duas.
 *
 * As duas vêm da mesma coleta de 5 minutos, mas guardam janelas diferentes: o
 * KV do Worker cobre 72h e começa vazio (leva três dias para encher depois de
 * recriado); o JSON estático guarda até 7 dias, mas só o que cabe no teto de
 * tamanho do coletor, e tem os pontos esparsos de antes da coleta de 5 minutos. Preferir só uma delas encolheria o
 * gráfico logo depois de um deploy do Worker (ou de um KV recriado), que é
 * justamente quando a janela ao vivo é mais curta.
 *
 * Então o estático vale até onde a janela ao vivo começa, e dali em diante
 * vale a ao vivo, que é mais densa. Onde as duas se sobrepõem, a ao vivo ganha.
 */
function mergePoints(
  staticPoints: readonly HistoryPointDTO[],
  livePoints: readonly HistoryPointDTO[]
): HistoryPointDTO[] {
  if (livePoints.length === 0) return [...staticPoints];
  const liveStart = Date.parse(livePoints[0]!.timestamp);
  const older = staticPoints.filter((p) => Date.parse(p.timestamp) < liveStart);
  return [...older, ...livePoints];
}

/**
 * As duas leituras do histórico, ou só a que deu certo: o arquivo estático fora do
 * ar não derruba a fonte ao vivo, nem o contrário. Só lança quando as duas falham.
 */
async function bothOrOne<T>(
  statPromise: Promise<T>,
  livePromise: Promise<T>
): Promise<[T | undefined, T | undefined]> {
  const [stat, live] = await Promise.allSettled([statPromise, livePromise]);
  if (stat.status === 'rejected' && live.status === 'rejected') throw live.reason;
  if (live.status === 'rejected') {
    console.warn('Histórico ao vivo indisponível; usando só o estático.', live.reason);
  }
  if (stat.status === 'rejected') {
    console.warn('Histórico estático indisponível; usando só o ao vivo.', stat.reason);
  }
  return [
    stat.status === 'fulfilled' ? stat.value : undefined,
    live.status === 'fulfilled' ? live.value : undefined,
  ];
}

/**
 * Combina duas fontes: a AO VIVO (Worker/API) e a ESTÁTICA (JSONs versionados
 * pelo GitHub Actions), com a estática sempre como rede de segurança.
 *
 * O histórico prefere a fonte ao vivo: o KV que a coleta grava a cada 5 minutos
 * cobre as 72h inteiras, e o history.json, preso ao teto de tamanho, pode cobrir
 * menos. Se o Worker não tiver o binding de KV, ou ainda não tiver janela
 * acumulada, o estático assume: um monitor de disponibilidade não pode sair do ar junto
 * com sua própria fonte.
 */
export class HybridDataSource implements DataSource {
  constructor(
    private readonly live: DataSource,
    private readonly history: DataSource
  ) {}

  public async getStatus(filters?: StatusFilters): Promise<StatusSnapshotDTO> {
    try {
      return await this.live.getStatus(filters);
    } catch (err) {
      // A fonte ao vivo (Worker/API) caiu: em vez de derrubar o dashboard,
      // servimos o último snapshot estático versionado. Um monitor de
      // disponibilidade não pode sair do ar junto com sua própria fonte.
      console.warn('Fonte ao vivo indisponível em getStatus; usando o estático.', err);
      return this.history.getStatus(filters);
    }
  }

  public async getHistory(id: string, period: HistoryPeriod): Promise<HistoryResponseDTO> {
    const [stat, live] = await bothOrOne(
      this.history.getHistory(id, period),
      this.live.getHistory(id, period)
    );
    if (!stat || !live) return (live ?? stat)!;
    return { id, period, points: mergePoints(stat.points, live.points) };
  }

  public async getHistorySeries(): Promise<HistorySeries> {
    const [stat, live] = await bothOrOne(
      this.history.getHistorySeries(),
      this.live.getHistorySeries()
    );
    if (!stat || !live) return (live ?? stat)!;
    const merged: HistorySeries = { ...stat };
    for (const [id, points] of Object.entries(live)) {
      merged[id] = mergePoints(stat[id] ?? [], points);
    }
    return merged;
  }

  public getTechnicalNotes(): Promise<TechnicalNotesFileDTO> {
    // Conteúdo estático (como o histórico), delega à fonte versionada.
    return this.history.getTechnicalNotes();
  }

  public getDetails(): Promise<DetailSnapshotDTO> {
    // O detalhe só sai da coleta do Actions, publicado no Pages: delega à estática.
    return this.history.getDetails();
  }

  public getNews(): Promise<NewsFileDTO> {
    // O feed de notícias também só sai do Actions: delega à estática.
    return this.history.getNews();
  }

  public getClassTrib(): Promise<ClassTribFileDTO | null> {
    // A tabela de cClassTrib também só sai do Actions.
    return this.history.getClassTrib();
  }

  public getUptimeDaily(): Promise<UptimeDailyDTO> {
    // Só o Actions grava a disponibilidade por dia: delega à estática.
    return this.history.getUptimeDaily();
  }

  public getIncidentArchive(): Promise<IncidentArchiveDTO> {
    // O arquivo de ocorrências também só sai do Actions.
    return this.history.getIncidentArchive();
  }

  public getBrazilLatency(): Promise<BrazilLatencyDTO | null> {
    // A medida de São Paulo também só sai do Actions.
    return this.history.getBrazilLatency();
  }

  public getNfse(): Promise<NfseFileDTO | null> {
    // A NFS-e Nacional também só sai do Actions.
    return this.history.getNfse();
  }

  public getMaintenance(): Promise<MaintenanceFileDTO | null> {
    // As paradas anunciadas também só saem do Actions.
    return this.history.getMaintenance();
  }

  public getNfseMunicipalities(): Promise<NfseMunicipalitiesFileDTO | null> {
    // A lista de municípios também só sai do Actions.
    return this.history.getNfseMunicipalities();
  }

  public getMonthlyReports(): Promise<MonthlyReportsFileDTO | null> {
    // Os relatórios mensais também só saem do Actions.
    return this.history.getMonthlyReports();
  }
}
