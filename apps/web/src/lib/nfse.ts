import type {
  NfseFileDTO,
  NfseServiceDTO,
  NfseStatus,
  ServiceStateValue,
} from '@monitor-sefaz/contracts';
import { joinList } from './list.js';
import { formatUptime } from './monthlyReport.js';
import { isStale } from './time.js';

/** O estado da NFS-e nas cores e rótulos dos selos do resto do site. */
export const NFSE_STATE: Record<NfseStatus, ServiceStateValue> = {
  online: 'OPERATIONAL',
  slow: 'SLOWDOWN',
  offline: 'DOWN',
};

export const NFSE_LABEL: Record<NfseStatus, string> = {
  online: 'No ar',
  slow: 'Lenta',
  offline: 'Fora do ar',
};

/** O rótulo da API que ficou sem leitura na última rodada (`unread`). */
export const NFSE_UNREAD_LABEL = 'Sem leitura';

/** O que a página diz da API agora: a última leitura não vale pela rodada sem leitura. */
export function nfseLabel(service: NfseServiceDTO): string {
  return service.unread ? NFSE_UNREAD_LABEL : NFSE_LABEL[service.status];
}

const STRIP_STATE: Record<string, ServiceStateValue | null> = {
  o: 'OPERATIONAL',
  s: 'SLOWDOWN',
  x: 'DOWN',
};

/** A medição sai na mesma coleta do resto: vale o mesmo limite de 30 minutos. */
export function isNfseStale(file: NfseFileDTO, now: number = Date.now()): boolean {
  const at = Date.parse(file.measuredAt);
  return !Number.isFinite(at) || isStale(at, now);
}

export interface StripCell {
  /** Início do intervalo, em ms. */
  readonly start: number;
  readonly state: ServiceStateValue | null;
}

/** As 24 h de uma API em células, da mais antiga à mais nova. */
export function nfseStrip(file: NfseFileDTO, service: NfseServiceDTO): StripCell[] {
  const start = Date.parse(file.start);
  const step = file.stepMinutes * 60_000;
  return [...service.strip].map((c, i) => ({
    start: start + i * step,
    state: STRIP_STATE[c] ?? null,
  }));
}

/** As APIs de produção primeiro (as que emitem de verdade), depois as de testes. */
export function nfseGroups(file: NfseFileDTO): {
  production: NfseServiceDTO[];
  restricted: NfseServiceDTO[];
} {
  return {
    production: file.services.filter((s) => s.environment === 'producao'),
    restricted: file.services.filter((s) => s.environment === 'producao-restrita'),
  };
}

/**
 * O pior estado da produção, para o selo; `null` sem leitura. Se o que foi lido está no ar mas
 * falta uma das APIs, também é `null`: não dá para dizer que a NFS-e está no ar.
 */
export function worstNfseStatus(file: NfseFileDTO): NfseStatus | null {
  const { production } = nfseGroups(file);
  const read = production.filter((s) => !s.unread);
  if (read.some((s) => s.status === 'offline')) return 'offline';
  if (read.some((s) => s.status === 'slow')) return 'slow';
  return read.length > 0 && read.length === production.length ? 'online' : null;
}

const names = (services: readonly NfseServiceDTO[]) => joinList(services.map(shortName));

/** O pior estado de produção, para a frase do topo. */
export function nfseHeadline(file: NfseFileDTO): { status: NfseStatus | 'unread'; text: string } {
  const { production } = nfseGroups(file);
  const unread = production.filter((s) => s.unread);
  const read = production.filter((s) => !s.unread);
  const down = read.filter((s) => s.status === 'offline');
  const slow = read.filter((s) => s.status === 'slow');
  if (unread.length && !read.length) {
    return {
      status: 'unread',
      text: 'Sem leitura da NFS-e Nacional na última medição: a falha foi na rede da coleta, e uma sonda no Brasil alcançou o servidor.',
    };
  }
  const rest = unread.length
    ? ` ${names(unread)} ${unread.length > 1 ? 'ficaram' : 'ficou'} sem leitura.`
    : '';
  if (down.length) {
    return {
      status: 'offline',
      text:
        (down.length === production.length
          ? 'A NFS-e Nacional não respondeu na última medição.'
          : `${names(down)} não respondeu na última medição.`) + rest,
    };
  }
  if (slow.length) {
    return {
      status: 'slow',
      text: `${names(slow)} ${slow.length > 1 ? 'responderam' : 'respondeu'} devagar na última medição.${rest}`,
    };
  }
  if (unread.length) {
    return { status: 'unread', text: `${names(read)} respondeu na última medição.${rest}` };
  }
  return { status: 'online', text: 'Emissão e consulta responderam na última medição.' };
}

/** "Sefin Nacional", "ADN": o nome sem a explicação entre parênteses. */
export function shortName(service: { name: string }): string {
  return service.name.replace(/\s*\(.*\)$/, '');
}

/** "99,82%" com duas casas, arredondado para baixo, como no resto do site. */
export function formatNfseUptime(ratio: number | null): string | null {
  return ratio === null ? null : formatUptime(ratio * 100);
}
