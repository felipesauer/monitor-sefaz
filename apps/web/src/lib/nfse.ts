import type {
  NfseFileDTO,
  NfseServiceDTO,
  NfseStatus,
  ServiceStateValue,
} from '@monitor-sefaz/contracts';

/** Passado disso sem medida nova, a página avisa que o dado é antigo. */
export const NFSE_MAX_AGE_MS = 3 * 60 * 60_000;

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

const STRIP_STATE: Record<string, ServiceStateValue | null> = {
  o: 'OPERATIONAL',
  s: 'SLOWDOWN',
  x: 'DOWN',
};

export function isNfseStale(file: NfseFileDTO, now: number = Date.now()): boolean {
  const at = Date.parse(file.measuredAt);
  return !Number.isFinite(at) || now - at > NFSE_MAX_AGE_MS;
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

/** O pior estado de produção, para a frase do topo. */
export function nfseHeadline(file: NfseFileDTO): { status: NfseStatus; text: string } {
  const { production } = nfseGroups(file);
  const down = production.filter((s) => s.status === 'offline');
  const slow = production.filter((s) => s.status === 'slow');
  if (down.length) {
    return {
      status: 'offline',
      text:
        down.length === production.length
          ? 'A NFS-e Nacional não respondeu na última medição.'
          : `${down.map((s) => shortName(s)).join(' e ')} não respondeu na última medição.`,
    };
  }
  if (slow.length) {
    return {
      status: 'slow',
      text: `${slow.map((s) => shortName(s)).join(' e ')} ${slow.length > 1 ? 'responderam' : 'respondeu'} devagar na última medição.`,
    };
  }
  return { status: 'online', text: 'Emissão e consulta responderam na última medição.' };
}

/** "Sefin Nacional", "ADN": o nome sem a explicação entre parênteses. */
export function shortName(service: NfseServiceDTO): string {
  return service.name.replace(/\s*\(.*\)$/, '');
}

/** "99,82%" com duas casas, arredondado para baixo, como no resto do site. */
export function formatNfseUptime(ratio: number | null): string | null {
  if (ratio === null) return null;
  const pct = Math.floor(ratio * 10_000) / 100;
  return `${pct.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}
