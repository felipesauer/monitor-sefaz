import type { ServiceStateValue } from '@monitor-sefaz/contracts';
import { isUp, uptimeDay } from '@monitor-sefaz/contracts/lite';
import type { HistorySeries } from '../api/DataSource.js';
import { STATE_SEVERITY } from '../components/serviceState.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Meia-noite (horário de Brasília) do dia em que cai `ms`. */
export function brasiliaMidnight(ms: number): number {
  return Date.parse(`${uptimeDay(ms)}T00:00:00-03:00`);
}

/**
 * O contexto dos números do topo, tirado do histórico de 3 dias numa passada
 * só (são ~200 séries):
 * - o pior estado de cada uma das últimas 24 horas;
 * - quantos serviços tiveram problema (queda ou instabilidade) nessas 24 horas;
 * - a disponibilidade de hoje e a de ontem, no horário de Brasília;
 * - o tempo de acesso médio de cada hora das últimas 24 e o dos últimos 3 dias.
 *
 * "Sem dados" (ERROR) é falha da fonte, não da SEFAZ: não conta como queda nem
 * entra na disponibilidade, como no resto do site.
 */
export interface Trends {
  /** Pior estado de cada hora, da mais antiga para a atual; null sem leitura. */
  hourly: (ServiceStateValue | null)[];
  /**
   * Serviços com ao menos uma leitura fora do ar ou instável nas últimas 24
   * horas: a mesma janela da barra de horas ao lado, para os dois não se
   * contradizerem (uma hora vermelha ontem à tarde com "nenhuma queda hoje").
   */
  failed24h: number;
  /** Disponibilidade de hoje até agora (0–100), ou null sem leitura. */
  availabilityToday: number | null;
  /** Disponibilidade do dia inteiro de ontem (0–100), ou null sem leitura. */
  availabilityYesterday: number | null;
  /** Tempo de acesso médio de cada hora (ms), da mais antiga para a atual. */
  latencyHourly: (number | null)[];
  /** Tempo de acesso médio dos últimos 3 dias (ms), ou null sem medida. */
  latency3d: number | null;
}

interface Acc {
  up: number;
  total: number;
}

const pct = ({ up, total }: Acc): number | null => (total > 0 ? (up / total) * 100 : null);

/**
 * `keep` escolhe as séries (pelo id, "NFe:SP"); sem ele entram todas. `end` é
 * o instante da última coleta, que fecha a janela.
 */
export function computeTrends(
  series: HistorySeries,
  end: number,
  keep: (id: string) => boolean = () => true,
  hours = 24
): Trends {
  const today = brasiliaMidnight(end);
  const yesterday = today - DAY_MS;
  const start24 = end - hours * HOUR_MS;
  const start3d = end - 3 * DAY_MS;

  const hourly: (ServiceStateValue | null)[] = Array.from({ length: hours }, () => null);
  const latSum = new Array<number>(hours).fill(0);
  const latCount = new Array<number>(hours).fill(0);
  let lat3Sum = 0;
  let lat3Count = 0;
  const todayAcc: Acc = { up: 0, total: 0 };
  const yesterdayAcc: Acc = { up: 0, total: 0 };
  let failed24h = 0;

  for (const [id, points] of Object.entries(series)) {
    if (!keep(id)) continue;
    let failed = false;
    for (const p of points) {
      const t = Date.parse(p.timestamp);
      if (Number.isNaN(t) || t > end || t < start3d) continue;
      if (p.latencyMs != null && p.latencyMs > 0) {
        lat3Sum += p.latencyMs;
        lat3Count += 1;
      }
      const read = p.state !== 'ERROR';
      const day = t >= today ? todayAcc : t >= yesterday ? yesterdayAcc : null;
      if (read && day) {
        day.total += 1;
        if (isUp(p.state)) day.up += 1;
      }
      const worst = p.worstState ?? p.state;
      if (t >= start24 && worst !== 'ERROR') {
        if (!isUp(worst)) failed = true;
        const i = Math.min(hours - 1, Math.floor((t - start24) / HOUR_MS));
        const cur = hourly[i];
        if (!cur || STATE_SEVERITY[worst] > STATE_SEVERITY[cur]) hourly[i] = worst;
        if (read && p.latencyMs != null && p.latencyMs > 0) {
          latSum[i] = latSum[i]! + p.latencyMs;
          latCount[i] = latCount[i]! + 1;
        }
      }
    }
    if (failed) failed24h += 1;
  }

  return {
    hourly,
    failed24h,
    availabilityToday: pct(todayAcc),
    availabilityYesterday: pct(yesterdayAcc),
    latencyHourly: latSum.map((sum, i) =>
      latCount[i]! > 0 ? Math.round(sum / latCount[i]!) : null
    ),
    latency3d: lat3Count > 0 ? Math.round(lat3Sum / lat3Count) : null,
  };
}

/**
 * "Nenhum problema em 24 h", "1 com problema em 24 h", "3 com problema em 24 h".
 * Conta queda e instabilidade juntas, como as horas laranja e vermelhas da
 * barra ao lado: "caíram" ficaria errado quando a barra só tem laranja.
 */
export function problems24h(n: number): string {
  if (n === 0) return 'Nenhum problema em 24 h';
  return `${n} com problema em 24 h`;
}

const PP = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/**
 * A disponibilidade de hoje contra a de ontem, em pontos percentuais e em
 * palavras: "igual a ontem", "0,3 pp abaixo de ontem". Diferença menor que
 * 0,05 pp conta como igual (é o arredondamento do número mostrado).
 */
export function compareWithYesterday(
  today: number | null,
  yesterday: number | null
): { text: string; tone: 'ok' | 'bad' | 'neutral' } | null {
  if (today === null || yesterday === null) return null;
  const diff = today - yesterday;
  if (Math.abs(diff) < 0.05) return { text: 'igual a ontem', tone: 'neutral' };
  const amount = `${PP.format(Math.abs(diff))} ${Math.abs(diff) >= 2 ? 'pontos' : 'ponto'}`;
  return diff > 0
    ? { text: `${amount} acima de ontem`, tone: 'ok' }
    : { text: `${amount} abaixo de ontem`, tone: 'bad' };
}

/**
 * Uma lista curta de nomes: "BA", "BA e MT", "BA, MT e SP", "BA, MT e mais 3".
 */
export function shortList(items: readonly string[], max = 3): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length <= max) return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
  return `${items.slice(0, max - 1).join(', ')} e mais ${items.length - (max - 1)}`;
}
