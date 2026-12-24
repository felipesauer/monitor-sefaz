import { useQuery } from '@tanstack/react-query';
import type { HistoryPeriod } from '@monitor-sefaz/contracts';
import { dataSource } from '../api/index.js';

/**
 * Intervalo de polling padrão. Substitui o SSE no modo estático (GitHub Pages,
 * sem servidor persistente); no modo API/Worker também mantém o dado fresco.
 */
export const POLL_INTERVAL_MS = 60_000;

/** `false` pausa o polling (controle de auto-refresh no header). */
export function useStatusSnapshot(refreshMs: number | false = POLL_INTERVAL_MS) {
  return useQuery({
    queryKey: ['status'],
    queryFn: () => dataSource.getStatus(),
    refetchInterval: refreshMs,
  });
}

/** O histórico de um serviço. Relido como as séries: o painel fica aberto, e o topo dele muda. */
export function useServiceHistory(id: string, period: HistoryPeriod) {
  return useQuery({
    queryKey: ['history', id, period],
    queryFn: () => dataSource.getHistory(id, period),
    refetchInterval: POLL_INTERVAL_MS * 5,
  });
}

/** Todas as séries (para os sparklines dos cards). Atualiza mais devagar. */
export function useHistorySeries() {
  return useQuery({
    queryKey: ['history-series'],
    queryFn: () => dataSource.getHistorySeries(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

/** Feed da aba de notícias. Muda no máximo de hora em hora → polling lento. */
export function useNews() {
  return useQuery({
    queryKey: ['news'],
    queryFn: () => dataSource.getNews(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

/** A tabela de cClassTrib. Muda no máximo uma vez por dia: sem polling. */
export function useClassTrib() {
  return useQuery({
    queryKey: ['class-trib'],
    queryFn: () => dataSource.getClassTrib(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Estado por operação de cada autorizador. Muda a cada coleta (5 min). */
export function useDetails() {
  return useQuery({
    queryKey: ['details'],
    queryFn: () => dataSource.getDetails(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

/** O arquivo de ocorrências de 90 dias. Com `enabled` falso, ainda não baixa. */
export function useIncidentArchive(enabled = true) {
  return useQuery({
    queryKey: ['incident-archive'],
    queryFn: () => dataSource.getIncidentArchive(),
    enabled,
    refetchInterval: POLL_INTERVAL_MS * 3,
    staleTime: POLL_INTERVAL_MS,
  });
}

export function useBrazilLatency() {
  return useQuery({
    queryKey: ['brazil-latency'],
    queryFn: () => dataSource.getBrazilLatency(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

export function useMonthlyReports() {
  return useQuery({
    queryKey: ['monthly-reports'],
    queryFn: () => dataSource.getMonthlyReports(),
    // Muda uma vez por mês: sem polling.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** As paradas que o SVRS anuncia. A coleta lê o portal de hora em hora. */
export function useMaintenance() {
  return useQuery({
    queryKey: ['maintenance'],
    queryFn: () => dataSource.getMaintenance(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

export function useNfse() {
  return useQuery({
    queryKey: ['nfse'],
    queryFn: () => dataSource.getNfse(),
    refetchInterval: POLL_INTERVAL_MS * 5,
    staleTime: POLL_INTERVAL_MS,
  });
}

/** A lista de municípios da NFS-e. Só baixa com `enabled`: quem não busca não a carrega. */
export function useNfseMunicipalities(enabled: boolean) {
  return useQuery({
    queryKey: ['nfse-municipalities'],
    queryFn: () => dataSource.getNfseMunicipalities(),
    enabled,
    // Muda uma vez por semana, no máximo: sem polling.
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** Disponibilidade por dia, para o relatório mensal. Muda a cada coleta, mas devagar. */
export function useUptimeDaily() {
  return useQuery({
    queryKey: ['uptime-daily'],
    queryFn: () => dataSource.getUptimeDaily(),
    refetchInterval: POLL_INTERVAL_MS * 15,
    staleTime: POLL_INTERVAL_MS * 5,
  });
}
