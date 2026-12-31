import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import {
  AxiosSoapClient,
  BatchChecker,
  CatalogAuthorizerRegistry,
  CheckerFactory,
} from '@monitor-sefaz/core';
import { Notifier, parseDigestHour, parseNotifierConfig } from '@monitor-sefaz/notifier';
import { loadConfig } from './config.js';
import { loadCertificate } from './certificate.js';
import { buildApp } from './app.js';
import { shutdown } from './shutdown.js';
import { connectRedis, connectSubscriber } from './store/connectRedis.js';
import { RedisStatusStore } from './store/RedisStatusStore.js';
import { RedisDigestState } from './store/DigestState.js';
import { RedisPendingNoticesStore } from './store/PendingNoticesStore.js';
import { DailyDigest } from './services/DailyDigest.js';
import { NfseMonitor } from './services/NfseMonitor.js';
import { SummaryService } from './services/SummaryService.js';
import { Scheduler } from './scheduler/Scheduler.js';
import { StatusBroadcaster } from './realtime/StatusBroadcaster.js';
import type { StatusSource } from './sources/StatusSource.js';
import { SoapStatusSource } from './sources/SoapStatusSource.js';
import { AvailabilityStatusSource } from './sources/AvailabilityStatusSource.js';
import { HybridStatusSource } from './sources/HybridStatusSource.js';

/**
 * Carrega variáveis de um arquivo `.env` para `process.env` (Node ≥20.12), sem
 * dependência externa. Procura o `.env` na raiz do monorepo (dois níveis acima
 * de apps/api) e, como fallback, no diretório de trabalho atual. Variáveis já
 * definidas no ambiente têm precedência (o .env não sobrescreve). Se o arquivo
 * não existir, segue silenciosamente: em produção as vars vêm do ambiente.
 */
function loadDotEnv(): void {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, '../../../.env'), resolve(process.cwd(), '.env')];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      process.loadEnvFile(path);
    } catch {
      // arquivo ilegível/malformado: ignora e usa só o ambiente do processo
    }
    return;
  }
}

/** Entrypoint: conecta o Redis, monta a API e inicia o scheduler de checagens. */
async function main(): Promise<void> {
  loadDotEnv();
  const config = loadConfig();
  // Certificado A1 opcional para mTLS, validado antes de abrir o Redis: só a
  // fonte SOAP o exige, e sem ele válido ela para aqui.
  const certificate = loadCertificate(config);
  // Até a API existir, os erros vão para o console; depois, para o log dela.
  let logError = (message: string): void => console.error(message);
  const redis = connectRedis(config.redisUrl, (m) => logError(m));
  const subscriber = connectSubscriber(config.redisUrl, (m) => logError(m));

  const store = new RedisStatusStore(redis, () => Date.now(), config.historyRetentionMs);
  const broadcaster = new StatusBroadcaster(subscriber);
  // Sem esperar: com o Redis fora, a API sobe e responde 503, e a assinatura se
  // completa quando ele voltar.
  broadcaster
    .start()
    .catch((err: Error) => logError(`Tempo real sem assinatura no Redis: ${err.message}`));

  // Seleciona a fonte de status. Padrão: consenso multi-fonte (as quatro fontes
  // oficiais, com o IntegraNotas preenchendo lacunas), o MESMO motor do collector,
  // para os números baterem entre os dois.
  // Opt-in: 'soap' (consulta direta, exige cert A1) ou 'availability' (só
  // scraping da página oficial).
  let source: StatusSource;
  if (config.statusSource === 'soap') {
    if (!config.verifySefazTls) {
      console.warn(
        'SEFAZ_TLS_VERIFY=false: a API aceita qualquer certificado de servidor, e o status pode ser forjado no caminho.'
      );
    }
    const checker = CheckerFactory.create({
      client: new AxiosSoapClient({ certificate, rejectUnauthorized: config.verifySefazTls }),
      options: { timeoutMs: config.timeoutMs },
    });
    source = new SoapStatusSource(
      new BatchChecker(checker, config.concurrency),
      new CatalogAuthorizerRegistry()
    );
  } else if (config.statusSource === 'availability') {
    source = new AvailabilityStatusSource();
  } else {
    source = new HybridStatusSource();
  }

  // Diretório do front buildado (apps/web/dist), servido em produção.
  const here = dirname(fileURLToPath(import.meta.url));
  const webDistDir = resolve(here, '../../web/dist');

  const app = await buildApp({
    store,
    broadcaster,
    rateLimitMax: config.rateLimitMax,
    trustProxy: config.trustProxy,
    webDistDir,
    logger: true,
    ...(config.nfseCheck ? { nfseStore: store } : {}),
  });
  logError = (message) => app.log.error(message);

  // Notificador externo (opcional): ativo só se houver NOTIFY_* no ambiente.
  const notifier = new Notifier(parseNotifierConfig(process.env));
  if (notifier.enabled) {
    app.log.info('Notificações externas habilitadas');
  }

  const scheduler = new Scheduler(
    source,
    store,
    { cronExpression: config.cronExpression, environments: config.environments },
    { info: (m) => app.log.info(m), error: (m) => app.log.error(m) },
    notifier,
    undefined,
    new DailyDigest(
      parseDigestHour(process.env.NOTIFY_DIGEST_HOUR),
      notifier,
      new RedisDigestState(redis),
      new SummaryService(),
      (failure) => app.log.error(`Resumo diário: ${failure}`)
    ),
    new RedisPendingNoticesStore(redis),
    config.nfseCheck ? new NfseMonitor(store, (m) => app.log.error(m)) : undefined
  );

  const stop = (): void => {
    app.log.info('Encerrando...');
    // Para o cron já, e espera a rodada por último: enquanto ela termina, o resto fecha.
    const round = scheduler.stop();
    void shutdown({
      steps: [() => broadcaster.stop(), () => app.close(), () => round, () => redis.disconnect()],
      exit: (code) => process.exit(code),
      logError,
    });
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  await app.listen({ port: config.port, host: config.host });
  scheduler.start();
}

void main();
