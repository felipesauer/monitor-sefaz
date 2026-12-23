import { DocumentType, type UF } from '@monitor-sefaz/catalog';
import { ServiceState } from '../domain/types.js';
import { backoffMs, defaultSleeper, type Sleeper } from '../domain/retry.js';

/** Status por UF de um documento, como exposto pelo IntegraNotas. */
export interface IntegraNotasRow {
  readonly uf: UF;
  readonly state: ServiceState;
  /** "Tempo médio" reportado (segundos); `null` = sem dados. */
  readonly tMedSeconds: number | null;
}

/** Uma UF no JSON do IntegraNotas (`/api/sefaz/<doc>`). */
interface IntegraNotasState {
  uf?: unknown;
  /** `normal` | `instavel` | `lenta` | `parada` | `contingencia`. */
  situacao?: unknown;
  /** Tempo médio da SEFAZ em segundos; `null` = sem dados. */
  tempo_medio?: unknown;
  /** Se há SVC disponível para a UF (não que ela esteja ativa). */
  svc_disponivel?: unknown;
}

/** Formato cru do JSON do IntegraNotas (`/api/sefaz/<doc>`). */
interface IntegraNotasPayload {
  tipo?: unknown;
  /**
   * A hora da resposta, e não a da consulta à SEFAZ: em 180 leituras durante 1 hora teve
   * sempre 0 ou 1 s de idade. Não serve para descartar uma leitura velha (ADR-127).
   */
  consultado_em?: unknown;
  estados?: unknown;
}

/** Transporte HTTP injetável (axios no Node, fetch no Worker). */
export interface IntegraNotasFetcher {
  (url: string): Promise<string>;
  /**
   * Abre a conexão com o host antes da requisição medida (ADR-23), para a
   * latência ser a resposta da API e não a abertura da conexão. Opcional: sem
   * ele, a medida inclui a conexão.
   */
  warmUp?: (url: string) => Promise<void>;
}

/** Resultado de uma busca: as linhas + a latência de REDE medida do fetch. */
export interface IntegraNotasFetchResult {
  readonly rows: IntegraNotasRow[];
  /** Tempo de ida-e-volta da requisição HTTP (ms), a latência real do documento. */
  readonly fetchLatencyMs: number;
}

const BASE = 'https://integranotas.com.br/api/sefaz';

/** Documentos cobertos pelo IntegraNotas que o monitor expõe. */
export const INTEGRANOTAS_DOCUMENTS: Partial<Record<DocumentType, string>> = {
  [DocumentType.NFe]: 'nfe',
  [DocumentType.NFCe]: 'nfce',
  [DocumentType.CTe]: 'cte',
  [DocumentType.MDFe]: 'mdfe',
  [DocumentType.DCe]: 'dce',
  [DocumentType.NFCom]: 'nfcom',
};

const VALID_UFS = new Set<string>([
  'AC',
  'AL',
  'AP',
  'AM',
  'BA',
  'CE',
  'DF',
  'ES',
  'GO',
  'MA',
  'MG',
  'MS',
  'MT',
  'PA',
  'PB',
  'PE',
  'PI',
  'PR',
  'RJ',
  'RN',
  'RO',
  'RR',
  'RS',
  'SC',
  'SE',
  'SP',
  'TO',
]);

/**
 * Mapeia a `situacao` do IntegraNotas para um `ServiceState`, pela legenda do
 * próprio monitor: normal (até 2 s), instável (2 a 5 s), lenta (acima de 5 s),
 * parada (sem resposta) e contingência (SVC ativa). Valor desconhecido → Error,
 * para a UF não aparecer como operacional por um rótulo que não entendemos.
 */
function mapState(situacao: string): ServiceState {
  switch (situacao.toLowerCase()) {
    case 'normal':
      return ServiceState.Operational;
    case 'contingencia':
      return ServiceState.Contingency;
    case 'instavel':
    case 'lenta':
      return ServiceState.SlowDown;
    case 'parada':
      return ServiceState.Down;
    default:
      return ServiceState.Error;
  }
}

/**
 * Cliente da API JSON pública de disponibilidade do IntegraNotas
 * (`GET /api/sefaz/<doc>`, sem token, documentada na página do monitor).
 *
 * Diferente das páginas oficiais da SEFAZ (que retornam HTML e exigem scraping),
 * o IntegraNotas devolve JSON limpo. Cobre os documentos POR UF (medição real
 * por estado, não derivada de autorizador). Até nov/2026 a fonte era a rota
 * `/doc/sefaz/monitor/<doc>` com o header `X-Requested-With`; ela passou a
 * devolver o HTML do site e foi trocada por esta. A latência de rede não é fornecida,
 * `tMedSeconds` é o "tempo médio" da SEFAZ em segundos (ou null).
 */
export class IntegraNotasProvider {
  constructor(
    private readonly fetcher: IntegraNotasFetcher,
    /** Relógio em ms; injetável para os testes serem determinísticos. */
    private readonly now: () => number = () => Date.now(),
    /** Sleeper do backoff entre tentativas; injetável para os testes não dormirem. */
    private readonly sleep: Sleeper = defaultSleeper,
    /** Fonte de aleatoriedade do jitter; injetável para o backoff ser determinístico. */
    private readonly random: () => number = Math.random
  ) {}

  public supportedDocuments(): DocumentType[] {
    return Object.keys(INTEGRANOTAS_DOCUMENTS) as DocumentType[];
  }

  /**
   * Busca e parseia a disponibilidade de um documento. Tenta algumas vezes com
   * backoff: o IntegraNotas é a única fonte que cobre UF-a-UF de forma completa
   * (preenche as lacunas das oficiais no consenso), então uma falha transitória
   * de rede aqui deixaria várias UFs sem dado. Como nas demais fontes ao vivo, se
   * todas as tentativas falharem LANÇA: o `IntegraNotasCollector` então pula o
   * documento (parse estrito, para não mascarar as fontes oficiais).
   */
  public async fetch(document: DocumentType, attempts = 3): Promise<IntegraNotasFetchResult> {
    const slug = INTEGRANOTAS_DOCUMENTS[document];
    if (!slug) {
      return { rows: [], fetchLatencyMs: 0 };
    }

    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt += 1) {
      try {
        return await this.fetchOnce(slug);
      } catch (err) {
        lastError = err;
      }
      if (attempt < attempts) {
        await this.sleep(backoffMs(attempt, this.random));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  /** Uma única tentativa: fetch cronometrado + parse estrito dos arrays paralelos. */
  private async fetchOnce(slug: string): Promise<IntegraNotasFetchResult> {
    // Cronometra a requisição: esta é a latência de REDE real do documento, a
    // métrica que o front exibe. O tMed do IntegraNotas é tempo médio da SEFAZ
    // em segundos inteiros (grosseiro: 0/1/6s), inútil como latência.
    const url = `${BASE}/${slug}`;
    await this.fetcher.warmUp?.(url);
    const start = this.now();
    const body = await this.fetcher(url);
    const fetchLatencyMs = this.now() - start;
    const parsed = JSON.parse(body) as IntegraNotasPayload;
    // Parse estrito: sem a lista de estados, ou com uma entrada sem UF/situação,
    // a fonte LANÇA e o IntegraNotasCollector pula o documento. Devolver vazio
    // esconderia do consenso que a fonte parou de responder no formato esperado.
    const estados = parsed?.estados;
    if (!Array.isArray(estados) || estados.length === 0) {
      throw new Error('IntegraNotas: payload sem a lista de estados');
    }

    const rows: IntegraNotasRow[] = [];
    for (const raw of estados as IntegraNotasState[]) {
      if (typeof raw?.uf !== 'string' || typeof raw.situacao !== 'string') {
        throw new Error('IntegraNotas: estado sem uf ou situacao');
      }
      const code = raw.uf.toUpperCase();
      if (!VALID_UFS.has(code)) {
        continue;
      }
      const tMed = typeof raw.tempo_medio === 'number' ? raw.tempo_medio : null;
      rows.push({
        uf: code as UF,
        state: mapState(raw.situacao),
        tMedSeconds: tMed !== null && tMed >= 0 ? tMed : null,
      });
    }
    return { rows, fetchLatencyMs };
  }
}

export { mapState as mapIntegraNotasState };
