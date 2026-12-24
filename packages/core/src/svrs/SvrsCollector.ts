import {
  Catalog,
  Environment,
  type AuthorizerCode,
  type DocumentType,
} from '@monitor-sefaz/catalog';
import { stateToCStat } from '../domain/cstat.js';
import { readError } from '../domain/readError.js';
import type { CollectedStatus } from '../availability/AvailabilityCollector.js';
import type { SvrsProvider } from './SvrsProvider.js';
import {
  aggregateState,
  representativeCStat,
  type SvrsAuthorizer,
  type SvrsAuthorizerStatus,
} from './SvrsParser.js';

/**
 * Leitura do SVRS mais velha que isto fica de fora: se o robô dele travar com a página
 * no ar, os serviços não podem seguir verdes. Em 168 leituras medidas em duas horas, a
 * mais nova de cada página nunca passou de 3 minutos.
 */
export const SVRS_MAX_AGE_MS = 15 * 60_000;

const DAY_MS = 24 * 60 * 60_000;
/** Brasília não tem horário de verão desde 2019: UTC-3 fixo. */
const BRASILIA_OFFSET_MS = 3 * 60 * 60_000;
/** Quanto o relógio do portal pode estar adiantado em relação ao nosso. */
const CLOCK_SKEW_MS = 5 * 60_000;

/**
 * A idade (ms) de um horário "HH:MM:SS" de Brasília. A página não traz o dia: vale a
 * última vez em que o relógio marcou essa hora, então 23:59 lido às 00:01 tem 2 minutos.
 * `null` quando o texto não é um horário.
 */
export function clockAge(time: string, now: number): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const [, hours, minutes, seconds] = match.map(Number);
  const shown = ((hours! * 60 + minutes!) * 60 + seconds!) * 1000;
  const age = (((now - BRASILIA_OFFSET_MS) % DAY_MS) - shown + DAY_MS) % DAY_MS;
  return age > DAY_MS - CLOCK_SKEW_MS ? 0 : age;
}

/** Mapeia o autorizador do portal SVRS para o `AuthorizerCode` do catálogo. */
function toAuthorizerCode(a: SvrsAuthorizer): AuthorizerCode {
  return a === 'SEFAZ-RS' ? 'RS' : 'SVRS';
}

/**
 * Coletor de status baseado no portal OFICIAL de disponibilidade do SVRS.
 *
 * O SVRS publica o status por AUTORIZADOR (SEFAZ-RS e o SVRS nacional), não por
 * UF: então expandimos autorizador→UF via `Catalog`, igual ao
 * `AvailabilityCollector`. Cobre as UFs que usam o SVRS como autorizador e os
 * documentos MDF-e/DC-e (nacionais no SVRS). É fonte oficial e independente do
 * IntegraNotas, com `cStat` real: ideal como fonte de PRECEDÊNCIA no consenso.
 */
export class SvrsCollector {
  public readonly name = 'svrs';
  private error?: string;

  constructor(
    private readonly provider: SvrsProvider,
    private readonly catalog = new Catalog(),
    private readonly now: () => number = () => Date.now(),
    private readonly maxAgeMs = SVRS_MAX_AGE_MS
  ) {}

  /** Documentos com página de disponibilidade no SVRS. */
  public supportedDocuments(): DocumentType[] {
    return this.provider.supportedDocuments();
  }

  /** O que a última coleta não conseguiu ler, e por quê. */
  public lastError(): string | undefined {
    return this.error;
  }

  public async collect(): Promise<CollectedStatus[]> {
    const out: CollectedStatus[] = [];
    // As páginas são buscadas em paralelo: com o portal fora do ar, cada uma
    // gasta as 3 tentativas com timeout antes de desistir, e em série isso
    // somava ~6 minutos por rodada. O resultado segue a ordem dos documentos.
    const documents = this.provider.supportedDocuments();
    const fetched = await Promise.allSettled(documents.map((d) => this.provider.fetch(d)));
    this.error = readError(documents, fetched);

    for (const [i, document] of documents.entries()) {
      const result = fetched[i];
      if (result?.status !== 'fulfilled') continue; // documento que falha não derruba os demais
      const authorizers: SvrsAuthorizerStatus[] = result.value;

      const byCode = new Map<AuthorizerCode, SvrsAuthorizerStatus>(
        authorizers.map((a) => [toAuthorizerCode(a.authorizer), a])
      );
      out.push(...this.expand(document, byCode));
    }

    return out;
  }

  /**
   * A conferência mais nova entre os webservices: um deles pode ficar horas parado com os
   * outros em dia. Compara a idade, e não o texto: depois da meia-noite, o "23:59" de
   * ontem é maior que o "00:01" de hoje. `null` sem nenhum horário na página.
   */
  private latestCheck(status: SvrsAuthorizerStatus): { time: string; age: number } | null {
    const now = this.now();
    let latest: { time: string; age: number } | null = null;
    for (const { lastCheckTime: time } of status.webServices) {
      const age = time === null ? null : clockAge(time, now);
      if (time !== null && age !== null && (!latest || age < latest.age)) latest = { time, age };
    }
    return latest;
  }

  /**
   * O estado e o `cStat` só com os webservices conferidos há pouco: um que parou no vermelho
   * deixaria todas as UFs do SVRS fora do ar com os outros em dia. A linha sem horário conta.
   */
  private freshStatus({ webServices }: SvrsAuthorizerStatus) {
    const now = this.now();
    const fresh = webServices.filter(({ lastCheckTime: time }) => {
      const age = time === null ? null : clockAge(time, now);
      return age === null || age <= this.maxAgeMs;
    });
    return { state: aggregateState(fresh), cStat: representativeCStat(fresh) };
  }

  /** Expande o status por-autorizador do SVRS para status por-UF. */
  private expand(
    document: DocumentType,
    byCode: Map<AuthorizerCode, SvrsAuthorizerStatus>
  ): CollectedStatus[] {
    const out: CollectedStatus[] = [];
    for (const entry of this.catalog.list(document, Environment.Production)) {
      const status = byCode.get(entry.authorizer);
      if (!status) {
        continue; // UF cujo autorizador o SVRS não publica
      }
      const check = this.latestCheck(status);
      if (check && check.age > this.maxAgeMs) {
        continue; // robô do SVRS parado: o consenso usa a próxima fonte
      }
      const { state, cStat } = this.freshStatus(status);
      out.push({
        document: entry.document,
        uf: entry.uf,
        authorizer: entry.authorizer,
        state,
        // Preferimos o cStat REAL do SVRS; se ausente, derivamos do estado.
        cStat: cStat ?? stateToCStat(state),
        // O SVRS não publica latência de rede; mantemos 0 (o consenso pode
        // herdar a latência de outra fonte). O timestamp do SVRS vira o frescor
        // exibido pelo front.
        latencyMs: 0,
        source: 'svrs',
        sourceCheckedAt: check?.time,
      });
    }
    return out;
  }
}
