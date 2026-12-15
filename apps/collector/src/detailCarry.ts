import {
  detailSnapshotSchema,
  type AuthorizerDetailDTO,
  type DetailSnapshotDTO,
} from '@monitor-sefaz/contracts';

/**
 * Por quanto tempo o detalhe de um autorizador que não carregou nesta coleta
 * ainda vale: seis rodadas de 5 minutos. Depois disso o autorizador some do
 * details.json, como antes, para o painel não mostrar um estado velho.
 */
export const DETAIL_CARRY_MAX_MS = 30 * 60_000;

function detailKey(d: AuthorizerDetailDTO): string {
  return `${d.document}|${d.authorizer}|${d.environment}|${d.source}`;
}

/** O details.json da coleta anterior, ou null se faltar ou vier quebrado. */
export function parsePreviousDetails(raw: unknown): DetailSnapshotDTO | null {
  const parsed = detailSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export interface DetailCarryResult {
  file: DetailSnapshotDTO;
  /** Autorizadores lidos nesta coleta. */
  fresh: number;
  /** Autorizadores que vieram da coleta anterior (a página não carregou agora). */
  carried: number;
}

/**
 * Junta o detalhe desta coleta com o da anterior. Quando o portal nacional está
 * lento, só parte das páginas carrega, e gravar só essa parte apagava do painel
 * as operações dos outros autorizadores até a coleta seguinte. Aqui, quem não
 * foi lido agora fica com a última leitura, marcada com `readAt`, por até
 * `DETAIL_CARRY_MAX_MS`.
 */
export function carryDetails(
  fresh: AuthorizerDetailDTO[],
  previous: DetailSnapshotDTO | null,
  generatedAt: string,
  maxAgeMs = DETAIL_CARRY_MAX_MS
): DetailCarryResult {
  const now = Date.parse(generatedAt);
  const authorizers: AuthorizerDetailDTO[] = fresh.map(({ readAt: _old, ...d }) => d);
  const seen = new Set(authorizers.map(detailKey));
  let carried = 0;

  for (const old of previous?.authorizers ?? []) {
    if (seen.has(detailKey(old))) continue;
    const readAt = old.readAt ?? previous!.generatedAt;
    const age = now - Date.parse(readAt);
    if (!(age >= 0 && age <= maxAgeMs)) continue;
    authorizers.push({ ...old, readAt });
    seen.add(detailKey(old));
    carried += 1;
  }

  return { file: { generatedAt, authorizers }, fresh: fresh.length, carried };
}
