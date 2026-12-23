import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  ConsensusCollector,
  DetailCollector,
  HttpAvailabilityProvider,
  TechnicalNotesProvider,
  createHttpTechnicalNotesFetcher,
  type AuthorizerDetail,
  type PageLog,
} from '@monitor-sefaz/core';
import { Catalog, DEFAULT_MIN_COVERAGE_RATIO, Environment, type UF } from '@monitor-sefaz/catalog';
import {
  detailSnapshotSchema,
  fromEnvironment,
  isKnownStatusSource,
  type HistoryFileDTO,
  type HistoryPointDTO,
  type ServiceStatusDTO,
  type SourceHealthDTO,
  type NotificationEventDTO,
  type StatusSnapshotDTO,
  type SummaryDTO,
  type TechnicalNoteDTO,
  compactFromSeries,
  COMPACT_HISTORY_STEP_MS,
  PERIOD_MS,
  pruneCompactHistory,
  summarizeServices,
  uptimeDay,
} from '@monitor-sefaz/contracts';
import type { SourceHealth } from '@monitor-sefaz/core';
import {
  describeFailures,
  Notifier,
  type NotifyResult,
  parseNotifierConfig,
  buildDigestEvent,
  parseDigestHour,
  utcDate,
} from '@monitor-sefaz/notifier';
import { buildTransitionEvents } from './notifyEvents.js';
import {
  notifyWithPending,
  saveNotifierState,
  type CollectorNotifierState,
} from './notifierState.js';
import { planSourceAlerts } from './sourceAlerts.js';
import { loadHistory } from './historyFile.js';
import { loadLastState, recordLastState } from './lastState.js';
import { fileBreakerStore } from './sefaPrBreaker.js';
import { receitaAges, sourceCoverage } from './sourceLog.js';
import { kvConfigFromEnv, kvRestStore, putRound } from './kvHistory.js';
import { carryDetails, parsePreviousDetails } from './detailCarry.js';
import {
  loadTechnicalNotes,
  reconcileTechnicalNotes,
  technicalNoteAlerts,
  technicalNoteEvents,
} from './technicalNotes.js';
import { capHistoryBytes, DEFAULT_HISTORY_MAX_BYTES } from './historyCap.js';
import { downsampleHistory } from './historyDownsample.js';
import { loadUptimeDaily, updateUptimeDaily } from './uptimeDaily.js';
import { loadIncidentArchive, updateIncidentArchive } from './incidentArchive.js';
import { loadMonthlyReports, updateMonthlyReports } from './monthlyReports.js';
import { parseNfseDaily, recordNfseDaily, seedNfseDaily } from './nfseDaily.js';
import { repairNfse } from './nfseRepair.js';
import {
  BRAZIL_STALE_AFTER_MS,
  brazilLatencyFile,
  brazilProbeStaleEvent,
  applyGlobalping,
  estimateFromConnect,
  hostsWithoutFirstByte,
  describeComparison,
  fetchBrazilProbe,
  lastBrazilMeasuredAt,
  probeUrlFrom,
} from './brazilLatency.js';
import {
  globalpingTcpHosts,
  measureFromBrazil,
  parseGlobalpingMemory,
  pickGlobalpingHosts,
  recentGlobalping,
  rememberGlobalping,
} from './globalping.js';
import {
  checkNfse,
  confirmNfse,
  describeNfse,
  nfseEvents,
  nfseFile,
  nfseReachFromEnv,
  nfseStates,
  parseNfseWindow,
  recordNfse,
} from './nfse.js';
import { hostKey, probeHosts } from './latencyProbe.js';
import { applyBrazilLatency, applyServerLatency } from './serverLatency.js';
import {
  brazilBuckets,
  brazilHistory,
  brazilHourMedian,
  parseBrazilWindow,
  recordBrazilProbe,
} from './brazilWindow.js';
import {
  medianLatencies,
  parseLatencyWindow,
  recordLatencies,
  type LatencyWindowFile,
} from './latencyWindow.js';
import { MAINTENANCE_STATE_FILE, calendarChanges, loadMaintenanceState } from './maintenance.js';
import { SVRS_CALENDAR_FILE, siteUrlFromRepository, svrsMaintenanceIcs } from './svrsCalendar.js';

/** Retenção do histórico estático (ms). Padrão 7 dias. */
const RETENTION_MS = Number(process.env.HISTORY_RETENTION_MS ?? 7 * 24 * 60 * 60 * 1000);

/** Teto de tamanho do history.json publicado; os pontos mais antigos saem primeiro. */
const HISTORY_MAX_BYTES = Number(process.env.HISTORY_MAX_BYTES ?? DEFAULT_HISTORY_MAX_BYTES);

/**
 * Fração mínima do catálogo que uma coleta precisa cobrir para ser publicada.
 * Default compartilhado com o worker via @monitor-sefaz/catalog; ajustável por env.
 */
const MIN_COVERAGE_RATIO = Number(process.env.MIN_COVERAGE_RATIO ?? DEFAULT_MIN_COVERAGE_RATIO);

/**
 * Converte a saúde por fonte do consenso (core) para o DTO do contrato. O `source`
 * do core é o rótulo livre da fonte; no consenso padrão coincide com o enum
 * `statusSource` (svrs/availability/integranotas). Fontes com rótulo fora do enum
 * são descartadas do diagnóstico (não quebram o summary).
 */
function toSourceHealthDTOs(sources: SourceHealth[]): SourceHealthDTO[] {
  return sources
    .filter((s): s is SourceHealth & { source: SourceHealthDTO['source'] } =>
      isKnownStatusSource(s.source)
    )
    .map((s) => ({
      source: s.source,
      official: s.official,
      collected: s.collected,
      expected: s.expected,
      coverage: s.coverage,
      degraded: s.degraded,
    }));
}

function buildSummary(
  services: ServiceStatusDTO[],
  generatedAt: string,
  sources?: SourceHealth[]
): SummaryDTO {
  return {
    environment: 'production',
    generatedAt,
    ...summarizeServices(services),
    ...(sources ? { sources: toSourceHealthDTOs(sources) } : {}),
  };
}

/** Tempo máximo de uma medição de latência; o servidor que demora mais fica sem número. */
const PROBE_TIMEOUT_MS = Number(process.env.LATENCY_PROBE_TIMEOUT_MS ?? 12_000);
/** Quantos hosts medir ao mesmo tempo (hoje são cerca de 40: todos de uma vez). */
const PROBE_CONCURRENCY = Number(process.env.LATENCY_PROBE_CONCURRENCY ?? 64);
/** Teto da rodada de medições; passado dele a coleta segue com quem já respondeu. */
const PROBE_DEADLINE_MS = Number(process.env.LATENCY_PROBE_DEADLINE_MS ?? 12_000);

function loadLatencyWindow(path: string): LatencyWindowFile {
  if (!existsSync(path)) return parseLatencyWindow(null);
  try {
    return parseLatencyWindow(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return parseLatencyWindow(null);
  }
}

/** O JSON do arquivo, ou `null` se ele faltar ou não der para ler. */
function readJsonOrNull(path: string): unknown {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/**
 * Grava a rodada no KV do Worker logo que o status fica pronto e deixa a marca
 * em `KV_WRITTEN_FILE` para o passo `kv-history` não gravar de novo. Sem as
 * variáveis do KV, ou se falhar, não faz nada além do aviso: o passo seguinte
 * do collect.yml grava a rodada como antes.
 */
async function writeRoundToKvNow(snapshot: StatusSnapshotDTO, summary: SummaryDTO): Promise<void> {
  const config = kvConfigFromEnv(process.env);
  if (!config) return;
  try {
    const history = await putRound(kvRestStore(config), summary, snapshot, (reason) =>
      console.warn(`KV: histórico gravado inválido (${reason}); recomeçando a janela.`)
    );
    const marker = process.env.KV_WRITTEN_FILE;
    if (marker) writeFileSync(marker, snapshot.generatedAt);
    console.log(
      `KV: rodada de ${snapshot.generatedAt} gravada logo após o status; ${Object.keys(history.segments).length} séries.`
    );
  } catch (err) {
    console.warn(
      `KV: gravação na coleta falhou (${err instanceof Error ? err.message : String(err)}); o passo seguinte tenta de novo.`
    );
  }
}

/**
 * Coleta as Notas Técnicas e reconcilia com o arquivo versionado, devolvendo as
 * NTs novas para notificar. Tolerante a falha: se a coleta de NTs falhar, NÃO
 * derruba a coleta de status: apenas não há NT nova nesta rodada.
 */
async function collectTechnicalNotes(outDir: string, now: string): Promise<TechnicalNoteDTO[]> {
  const path = join(outDir, 'technical-notes.json');
  try {
    const provider = new TechnicalNotesProvider(createHttpTechnicalNotesFetcher());
    const { notes: scraped, failures } = await provider.fetchWithDiagnostics();
    for (const f of failures) {
      console.warn(`Notas Técnicas: lista ${f.source} falhou (${f.error})`);
    }
    const { file, fresh } = reconcileTechnicalNotes(loadTechnicalNotes(path), scraped, now);
    writeFileSync(path, JSON.stringify(file, null, 2));
    return fresh;
  } catch (err) {
    console.warn(`Notas Técnicas: coleta falhou (${err instanceof Error ? err.message : err})`);
    return [];
  }
}

/**
 * Camada de detalhe (ADR-2): as operações de cada autorizador, por ambiente, a
 * partir das páginas que o consenso já baixou, mais as de homologação da Receita.
 * Tolerante a falha: sem o detalhe, a coleta de status segue normalmente.
 */
async function writeDetails(
  outDir: string,
  pages: PageLog,
  catalog: Catalog,
  generatedAt: string
): Promise<void> {
  try {
    const provider = new HttpAvailabilityProvider();
    const details: AuthorizerDetail[] = await new DetailCollector(catalog).collect(
      pages,
      (url, document) => provider.fetchPage(url, document)
    );
    const path = join(outDir, 'details.json');
    const { file, fresh, carried } = carryDetails(
      detailSnapshotSchema.parse({
        generatedAt,
        authorizers: details.map((d) => ({ ...d, environment: fromEnvironment(d.environment) })),
      }).authorizers,
      parsePreviousDetails(readJsonOrNull(path)),
      generatedAt
    );
    writeFileSync(path, JSON.stringify(detailSnapshotSchema.parse(file)));
    console.log(
      carried > 0
        ? `Detalhe: ${fresh} autorizadores × ambiente lidos agora e ${carried} mantidos da leitura anterior (página não carregou) → details.json`
        : `Detalhe: ${fresh} autorizadores × ambiente → details.json`
    );
  } catch (err) {
    console.warn(`Detalhe: falhou (${err instanceof Error ? err.message : err})`);
  }
}

/** Append do snapshot atual no histórico, podando pontos fora da retenção. */
function appendHistory(
  history: HistoryFileDTO,
  services: ServiceStatusDTO[],
  generatedAt: string
): HistoryFileDTO {
  const cutoff = Date.parse(generatedAt) - RETENTION_MS;
  const series: Record<string, HistoryPointDTO[]> = { ...history.series };

  for (const s of services) {
    const point: HistoryPointDTO = {
      timestamp: generatedAt,
      state: s.state,
      cStat: s.cStat,
      latencyMs: s.latencyMs,
      source: s.source,
    };
    const prev = series[s.id] ?? [];
    series[s.id] = [...prev, point].filter((p) => Date.parse(p.timestamp) >= cutoff);
  }

  // Poda também os IDs AUSENTES da coleta atual (UF/doc que sumiu da fonte, ou
  // coleta parcial sob fallback): sem isso suas séries nunca expiravam e o
  // history.json crescia sem limite, servindo pontos fora da janela de retenção.
  for (const id of Object.keys(series)) {
    const pruned = series[id]!.filter((p) => Date.parse(p.timestamp) >= cutoff);
    if (pruned.length === 0) {
      delete series[id];
    } else {
      series[id] = pruned;
    }
  }

  return { updatedAt: generatedAt, series };
}

async function main(): Promise<void> {
  const outDir = resolve(process.argv[2] ?? 'public/data');
  mkdirSync(outDir, { recursive: true });
  // Calendário da manutenção do SVRS, para assinar (svrsCalendar.ts). Gravado sempre,
  // com o que a última leitura dos avisos deixou (collect-maintenance.ts), o arquivo
  // publicado nunca some.
  writeFileSync(
    join(outDir, SVRS_CALENDAR_FILE),
    svrsMaintenanceIcs(
      siteUrlFromRepository(process.env.GITHUB_REPOSITORY),
      calendarChanges(loadMaintenanceState(join(outDir, MAINTENANCE_STATE_FILE)), Date.now())
    )
  );

  const generatedAt = new Date().toISOString();
  // Fonte multi-fonte com precedência oficial: SVRS e página oficial da Receita
  // (oficiais) decidem o estado; o IntegraNotas (mais completo) preenche as UFs
  // que as oficiais não publicam.
  const catalog = new Catalog();
  const pages: PageLog = new Map();
  const collector = ConsensusCollector.createForNode(
    catalog,
    MIN_COVERAGE_RATIO,
    pages,
    fileBreakerStore(join(outDir, 'sefapr-breaker.json'))
  );
  const productionHosts = catalog.listAll(Environment.Production).map((e) => hostKey(e.url));
  const { services: collected, sources: sourceHealth } = await collector.collectWithDiagnostics();
  for (const line of receitaAges(pages, Date.now())) console.log(line);
  console.log(sourceCoverage(sourceHealth));
  // A latência por servidor é medida DEPOIS da coleta, com todos os hosts de uma
  // vez: rodando junto, o trabalho da coleta atrasava o relógio da sonda e
  // inflava os números. Com o teto da rodada, o atraso máximo é previsível.
  const probeStart = Date.now();
  const measuredNow = await probeHosts(productionHosts, {
    timeoutMs: PROBE_TIMEOUT_MS,
    concurrency: PROBE_CONCURRENCY,
    deadlineMs: PROBE_DEADLINE_MS,
  });
  const probeSecs = (Date.now() - probeStart) / 1000;

  // Guarda de piso: se a coleta veio muito abaixo do catálogo, ambas as fontes
  // provavelmente falharam. Abortar com erro (sem escrever) faz o git não ver
  // diff, o último snapshot bom permanece, e o GitHub Actions falha visível,
  // em vez de publicar services:[] / availability:0 silenciosamente.
  if (!catalog.meetsCoverageFloor(collected.length, Environment.Production, MIN_COVERAGE_RATIO)) {
    const expected = catalog.listAll(Environment.Production).length;
    console.error(
      `Coleta abaixo do piso: ${collected.length} de ${expected} serviços ` +
        `(mínimo ${Math.floor(expected * MIN_COVERAGE_RATIO)}). ` +
        `Provável falha das fontes; abortando sem sobrescrever.`
    );
    process.exit(1);
  }

  const sourceServices: ServiceStatusDTO[] = collected.map((s) => ({
    id: `${s.document}:${s.uf}`,
    document: s.document,
    uf: s.uf,
    authorizer: s.authorizer,
    environment: fromEnvironment(Environment.Production),
    state: s.state,
    cStat: s.cStat,
    xMotivo: null,
    latencyMs: s.latencyMs,
    source: s.source,
    sourceCheckedAt: s.sourceCheckedAt,
    error: null,
    checkedAt: generatedAt,
  }));

  const latencyPath = join(outDir, 'latency-window.json');
  const latencyWindow = recordLatencies(loadLatencyWindow(latencyPath), measuredNow, generatedAt);
  writeFileSync(latencyPath, JSON.stringify(latencyWindow));
  const serverServices = applyServerLatency(
    sourceServices,
    (s) => {
      const entry = catalog.resolve(s.document, s.uf as UF, Environment.Production);
      return entry ? hostKey(entry.url) : null;
    },
    measuredNow,
    medianLatencies(latencyWindow)
  );
  const now = [...measuredNow.values()].sort((a, b) => a - b);
  const spread = now.length
    ? ` (mín ${now[0]} ms, mediana ${now[Math.floor(now.length / 2)]} ms, máx ${now[now.length - 1]} ms)`
    : '';
  console.log(
    `Latência por servidor: ${measuredNow.size} de ${new Set(productionHosts).size} hosts ` +
      `responderam em ${probeSecs.toFixed(1)} s${spread}`
  );

  // A mesma medida a partir de São Paulo, pelo Worker: vai para o site
  // (brazil-latency.json) e, comparada com a daqui, para o log. Sem resposta,
  // o arquivo anterior fica, e o site mostra de quando ele é; passada meia hora
  // sem medida nova, vira aviso (BRAZIL_PROBE_STALE) lá embaixo, com os outros.
  const probeUrl = probeUrlFrom(process.env.WORKER_URL, process.env.PROBE_URL);
  let brazilFailure: { lastMeasuredAt: string | null; reason: string } | null = null;
  const brazilWindowPath = join(outDir, 'brazil-latency-window.json');
  let brazilWindow = parseBrazilWindow(readJsonOrNull(brazilWindowPath));
  let answeredFromBrazil = new Set<string>();
  if (probeUrl) {
    const fetched = await fetchBrazilProbe(probeUrl);
    // Os servidores que recusam a Cloudflare: uma sonda Globalping no Brasil
    // mede esses antes da estimativa pela conexão (GLOBALPING=off desliga).
    let withGlobalping = fetched.report;
    const missing = withGlobalping ? hostsWithoutFirstByte(withGlobalping) : [];
    if (withGlobalping && missing.length && process.env.GLOBALPING !== 'off') {
      // Um pedaço por rodada, em rodízio; o resto usa a medida das rodadas
      // anteriores, se ainda vale (globalping-memory.json).
      const memoryPath = join(outDir, 'globalping-memory.json');
      let memory = parseGlobalpingMemory(readJsonOrNull(memoryPath));
      const chosen = pickGlobalpingHosts(missing, memory);
      // Quem recusou o TLS da sonda vai direto ao ping TCP (só a conexão).
      const tcpHosts = globalpingTcpHosts(memory, chosen, Date.now());
      const gp = await measureFromBrazil(chosen, {
        token: process.env.GLOBALPING_TOKEN,
        tcpHosts,
      });
      memory = rememberGlobalping(memory, gp.measures, new Date().toISOString());
      writeFileSync(memoryPath, JSON.stringify(memory));
      const usable = recentGlobalping(memory, missing, Date.now());
      const ok = new Set(gp.measures.filter((m) => m.outcome === 'ok').map((m) => m.host)).size;
      const tcp = gp.measures.filter((m) => m.kind === 'tcp' && m.outcome === 'ok').length;
      console.log(
        `Globalping: ${ok} de ${chosen.length} servidores medidos agora por sonda no Brasil` +
          (tcp ? ` (${tcp} só pela conexão TCP)` : '') +
          ', ' +
          `${usable.length} de ${missing.length} com medida válida (até 30 min)` +
          (gp.reason ? ` (${gp.reason})` : '')
      );
      const okHosts = new Set(gp.measures.filter((m) => m.outcome === 'ok').map((m) => m.host));
      for (const m of gp.measures.filter((x) => x.outcome !== 'ok' && !okHosts.has(x.host))) {
        console.log(`  ${m.host}: ${m.detail}`);
      }
      withGlobalping = applyGlobalping(withGlobalping, usable);
    }
    const result = withGlobalping ? { report: estimateFromConnect(withGlobalping) } : fetched;
    if (result.report) {
      for (const line of describeComparison(result.report, measuredNow)) console.log(line);
      brazilWindow = recordBrazilProbe(brazilWindow, result.report);
      writeFileSync(brazilWindowPath, JSON.stringify(brazilWindow));
      answeredFromBrazil = new Set(
        Object.entries(result.report.hosts)
          .filter(([, m]) => m.outcome === 'ok' && m.firstByteMs !== null)
          .map(([host]) => host)
      );
      // Todos os serviços do catálogo, inclusive os sem leitura de status (o
      // site diz se o servidor deles responde), com a medida da coleta ao lado.
      const hostById = new Map<string, string>(
        catalog
          .listAll(Environment.Production)
          .map((e) => [`${e.document}:${e.uf}`, hostKey(e.url)] as const)
      );
      const collectorMs = Object.fromEntries(
        serverServices.map((s) => [s.id, s.latencyKind === 'server' ? s.latencyMs : null])
      );
      const file = brazilLatencyFile(
        result.report,
        [...hostById.keys()],
        (id) => hostById.get(id) ?? null,
        collectorMs
      );
      file.history = brazilHistory(
        brazilBuckets(brazilWindow, result.report.measuredAt),
        [...hostById.keys()],
        (id) => hostById.get(id) ?? null
      );
      writeFileSync(join(outDir, 'brazil-latency.json'), JSON.stringify(file));
    } else {
      console.log(`Latência no Brasil: sem resposta (${result.reason}).`);
      const previousPath = join(outDir, 'brazil-latency.json');
      const lastMeasuredAt = lastBrazilMeasuredAt(
        existsSync(previousPath) ? readFileSync(previousPath, 'utf8') : null
      );
      brazilFailure = { lastMeasuredAt, reason: result.reason };
      const ageMs = lastMeasuredAt ? Date.parse(generatedAt) - Date.parse(lastMeasuredAt) : 0;
      if (ageMs >= BRAZIL_STALE_AFTER_MS) {
        console.warn(
          `Latência no Brasil parada: a última medida é de ${lastMeasuredAt} ` +
            `(há ${Math.floor(ageMs / 60_000)} min).`
        );
      }
    }
  }

  // NFS-e Nacional: as APIs do Sistema Nacional (Sefin e ADN) ficam fora do
  // catálogo dos autorizadores; a coleta abre a página pública de cada uma e
  // publica o estado e as últimas 24 h em nfse.json. Falha aqui não para a coleta.
  // Quedas que passaram a valer ou terminaram nesta rodada viram aviso, com os
  // outros, lá embaixo (push e canais do notifier).
  let nfseNotifications: NotificationEventDTO[] = [];
  let nfseNow: ReturnType<typeof nfseStates> = {};
  // Por dia, para o relatório mensal: a janela acima só guarda 7 dias.
  const nfseDailyPath = join(outDir, 'nfse-daily.json');
  let nfseDaily = parseNfseDaily(readJsonOrNull(nfseDailyPath));
  try {
    const nfseWindowPath = join(outDir, 'nfse-window.json');
    // Quem falhou sem nem conectar é conferido por uma sonda no Brasil: se ela
    // alcança o servidor, a falha é da rede desta máquina, e não vira queda.
    const { samples, note } = await confirmNfse(await checkNfse(), nfseReachFromEnv(process.env));
    if (note) console.log(note);
    console.log(describeNfse(samples));
    const repair = repairNfse(parseNfseWindow(readJsonOrNull(nfseWindowPath)), nfseDaily);
    if (repair.rounds) {
      console.log(
        `NFS-e Nacional: ${repair.rounds} rodadas antigas sem rota passaram a "sem leitura" ` +
          `(${repair.incidents} quedas a menos)`
      );
    }
    const previousNfse = repair.window;
    const nfseWindow = recordNfse(previousNfse, generatedAt, samples);
    nfseNotifications = nfseEvents(previousNfse, nfseWindow, generatedAt);
    nfseNow = nfseStates(nfseWindow);
    for (const e of nfseNotifications) console.log(`NFS-e Nacional: ${e.type} ${e.serviceId}`);
    writeFileSync(nfseWindowPath, JSON.stringify(nfseWindow));
    nfseDaily = recordNfseDaily(
      seedNfseDaily(repair.daily, previousNfse, uptimeDay(generatedAt)),
      samples,
      nfseNotifications,
      generatedAt
    );
    writeFileSync(nfseDailyPath, JSON.stringify(nfseDaily));
    writeFileSync(
      join(outDir, 'nfse.json'),
      JSON.stringify(nfseFile(nfseWindow, samples, generatedAt))
    );
  } catch (err) {
    console.warn(`NFS-e Nacional: medição falhou (${err instanceof Error ? err.message : err}).`);
  }

  // Nos cards, a medida de São Paulo, mais perto de quem emite; a da coleta
  // (nos EUA) fica para os servidores que não respondem ao Worker.
  const services = applyBrazilLatency(
    serverServices,
    (s) => {
      const entry = catalog.resolve(s.document, s.uf as UF, Environment.Production);
      return entry ? hostKey(entry.url) : null;
    },
    answeredFromBrazil,
    (host) => brazilHourMedian(brazilWindow, host, generatedAt)
  );
  const fromBrazil = services.filter((s) => s.latencyFrom === 'sao-paulo').length;
  if (answeredFromBrazil.size) {
    console.log(`Cards com a medida de São Paulo: ${fromBrazil} de ${services.length} serviços.`);
  }

  const snapshot: StatusSnapshotDTO = { environment: 'production', generatedAt, services };
  const summary = buildSummary(services, generatedAt, sourceHealth);
  const previousHistory = loadHistory(join(outDir, 'history.json'));
  // O estado anterior, contra o qual detectamos as transições para notificar.
  const lastStatePath = join(outDir, 'last-state.json');
  const lastState = loadLastState(lastStatePath, previousHistory, generatedAt);
  // Um ponto por hora nas horas que já passaram inteiras da última hora (ADR-22), e o teto de bytes
  // como trava: assim os 7 dias de retenção cabem no arquivo.
  const history = capHistoryBytes(
    downsampleHistory(
      appendHistory(previousHistory, services, generatedAt),
      Date.parse(generatedAt)
    ),
    HISTORY_MAX_BYTES
  );

  writeFileSync(join(outDir, 'status.json'), JSON.stringify(snapshot, null, 2));
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));
  writeFileSync(join(outDir, 'history.json'), JSON.stringify(history));
  const currentState = recordLastState(lastState, services, generatedAt);
  writeFileSync(lastStatePath, JSON.stringify(currentState));
  // O site baixa esta versão compacta para os minigráficos e a disponibilidade:
  // o estado só muda de linha quando muda e a latência vem por hora, nas 72h
  // que a tela usa. O history.json inteiro (7 dias, ponto a ponto) segue para o
  // feed e o painel de detalhe.
  writeFileSync(
    join(outDir, 'history-compact.json'),
    JSON.stringify(
      pruneCompactHistory(
        compactFromSeries(history.series, generatedAt, COMPACT_HISTORY_STEP_MS),
        PERIOD_MS['72h']
      )
    )
  );

  // Disponibilidade por dia, para o relatório mensal: o history.json só guarda
  // 7 dias, este arquivo guarda um par de contadores por serviço e por dia.
  const uptimeDailyPath = join(outDir, 'uptime-daily.json');
  const uptimeDaily = updateUptimeDaily(
    loadUptimeDaily(uptimeDailyPath),
    previousHistory,
    services,
    generatedAt
  );
  writeFileSync(uptimeDailyPath, JSON.stringify(uptimeDaily));

  // Arquivo de ocorrências de 90 dias: cada trecho fora do ar de cada serviço,
  // com início e fim, para a aba Ocorrências e o ranking mensal.
  const incidentsPath = join(outDir, 'incidents.json');
  const incidents = updateIncidentArchive(
    loadIncidentArchive(incidentsPath),
    previousHistory,
    services,
    generatedAt
  );
  writeFileSync(incidentsPath, JSON.stringify(incidents));

  // Relatório fixo de cada mês fechado, gravado no primeiro dia do mês seguinte
  // e nunca recalculado: sustenta as páginas /relatorios/AAAA-MM/.
  const reportsPath = join(outDir, 'monthly-reports.json');
  const reports = updateMonthlyReports(
    loadMonthlyReports(reportsPath),
    uptimeDaily,
    incidents,
    generatedAt,
    nfseDaily
  );
  writeFileSync(reportsPath, JSON.stringify(reports.file));
  if (reports.added.length) {
    console.log(`Relatório mensal gravado: ${reports.added.join(', ')}`);
  }

  console.log(
    `Coletado: ${services.length} serviços (${summary.operational} operacionais) → ${outDir}`
  );

  // O site ao vivo lê a rodada do KV do Worker. Ela vai para lá agora, junto
  // com o detalhe e as Notas Técnicas, e não depois deles: com o portal nacional
  // lento, esses dois levavam até 3 minutos e a rodada chegava atrasada ao site.
  // Detalhe e Notas Técnicas também rodam juntos: um não depende do outro.
  const [, , freshNotes] = await Promise.all([
    writeRoundToKvNow(snapshot, summary),
    writeDetails(outDir, pages, catalog, generatedAt),
    // Notas Técnicas: coleta própria (não afeta o piso de status). Atualiza o
    // technical-notes.json versionado e devolve as NTs novas para notificar.
    collectTechnicalNotes(outDir, generatedAt),
  ]);
  if (freshNotes.length > 0) {
    console.log(`Notas Técnicas: ${freshNotes.length} nova(s)`);
  }

  const transitions = buildTransitionEvents(lastState, services, generatedAt);

  // Avisos no navegador: as transições desta coleta (e as Notas Técnicas novas)
  // ficam num arquivo fora da
  // pasta publicada, para o passo de push do collect.yml entregar depois da
  // gravação no KV (`push.ts`). Sem PUSH_EVENTS_FILE, nada muda.
  const pushEventsFile = process.env.PUSH_EVENTS_FILE;
  if (pushEventsFile) {
    try {
      writeFileSync(
        pushEventsFile,
        JSON.stringify([
          ...transitions,
          ...nfseNotifications,
          ...technicalNoteEvents(freshNotes, generatedAt),
        ])
      );
    } catch (err) {
      console.warn(
        `Eventos para push não gravados: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  // Notificação (opcional): compara com o último estado conhecido e dispara
  // os eventos aos canais configurados. Sem nenhuma var NOTIFY_*, é no-op. Roda
  // DEPOIS de publicar os JSONs, uma falha de entrega não deve impedir a coleta.
  const notifier = new Notifier(parseNotifierConfig(process.env));
  for (const w of notifier.warnings) console.warn(`Configuração das notificações: ${w}`);
  const logFailures = (result: NotifyResult): void => {
    for (const f of describeFailures(result)) console.warn(`Notificação não entregue: ${f}`);
  };
  const notify = async (list: readonly NotificationEventDTO[]) => {
    const result = await notifier.notify(list);
    logFailures(result);
    return result;
  };
  if (notifier.enabled) {
    // Envolto em try/catch: os JSONs já foram publicados acima. Uma falha aqui
    // (montagem de evento, entrega) NÃO deve marcar o job como vermelho nem
    // impedir a coleta, apenas registra o aviso.
    try {
      const statePath = join(outDir, 'notifier-state.json');
      const now = new Date(generatedAt);
      const events = [
        ...transitions,
        ...technicalNoteAlerts(freshNotes, generatedAt),
        ...nfseNotifications,
      ];
      const { state, result, retried } = await notifyWithPending(
        notifier,
        statePath,
        events,
        ({ serviceId = '' }) => currentState.services[serviceId]?.state ?? nfseNow[serviceId],
        now.getTime(),
        (line) => console.warn(`Notificações: ${line}`)
      );
      logFailures(result);
      console.log(
        `Notificações: ${events.length} eventos` +
          (retried > 0 ? ` e ${retried} da coleta anterior` : '') +
          `, ${result.sent} entregues, ${result.failed} falharam`
      );
      let nextState: CollectorNotifierState = state;

      // Digest enviado SEPARADAMENTE para saber se ELE foi de fato entregue: só
      // então marcamos o dia como concluído. Isso evita "perder" o digest quando
      // nenhum canal entregou (rede caiu) ou quando NOTIFY_EVENTS o filtra, nesses
      // casos `digestSent === 0` e o state não avança, então uma próxima rodada do
      // mesmo dia tenta de novo.
      const digest = buildDigestEvent(
        summary,
        parseDigestHour(process.env.NOTIFY_DIGEST_HOUR),
        now,
        state.lastDigestDate
      );
      if (digest) {
        const { sent: digestSent } = await notify([digest]);
        if (digestSent > 0) {
          nextState = { ...nextState, lastDigestDate: utcDate(now) };
        } else {
          console.warn(
            'Digest não entregue a nenhum canal; não marcado como enviado (tentará de novo).'
          );
        }
      }

      // Sonda de São Paulo parada: avisa uma vez por parada (e lembra a cada 6 h).
      // Só marca como avisado quando algum canal entregou.
      const brazilStale = brazilFailure
        ? brazilProbeStaleEvent(
            brazilFailure.lastMeasuredAt,
            generatedAt,
            state.brazilProbeAlertedAt,
            brazilFailure.reason
          )
        : null;
      if (brazilStale) {
        const { sent: staleSent } = await notify([brazilStale]);
        if (staleSent > 0) nextState = { ...nextState, brazilProbeAlertedAt: generatedAt };
      }

      // Fonte oficial degradada: avisa depois de meia hora assim e lembra a cada 6 h. Só marca
      // como avisada a que algum canal recebeu.
      const alertedAt: Record<string, string> = { ...state.sourceDegradedAlertedAt };
      const rounds = state.sourceDegradedRounds ?? {};
      const plan = planSourceAlerts(summary.sources, alertedAt, rounds, generatedAt);
      for (const event of plan.events) {
        const { sent: degradedSent } = await notify([event]);
        if (degradedSent > 0) alertedAt[event.source!] = generatedAt;
      }
      for (const source of plan.recovered) {
        console.log(`Fonte ${source} voltou ao normal.`);
        delete alertedAt[source];
      }
      if (JSON.stringify(alertedAt) !== JSON.stringify(state.sourceDegradedAlertedAt ?? {})) {
        nextState = { ...nextState, sourceDegradedAlertedAt: alertedAt };
      }
      if (JSON.stringify(plan.rounds) !== JSON.stringify(rounds)) {
        nextState = { ...nextState, sourceDegradedRounds: plan.rounds };
      }

      if (nextState !== state) saveNotifierState(statePath, nextState);
    } catch (err) {
      console.warn(
        `Notificação falhou (coleta preservada): ${err instanceof Error ? err.message : err}`
      );
    }
  }
}

void main();
