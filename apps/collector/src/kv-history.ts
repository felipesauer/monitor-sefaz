import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { statusSnapshotSchema, summarySchema } from '@monitor-sefaz/contracts';
import { kvAlreadyWritten, kvConfigFromEnv, kvRestStore, putRound } from './kvHistory.js';

/**
 * Leva a rodada recém-coletada para o KV do Worker: o `summary.json` e o
 * `status.json` prontos para servir e o histórico compacto com o snapshot
 * acrescentado, tudo numa única chave (uma escrita por coleta). Roda no
 * `collect.yml` logo depois da coleta.
 *
 * Sem as três variáveis (num fork, por exemplo), não faz nada e sai com 0: o
 * histórico do KV é um extra, a coleta e o Pages não dependem dele.
 *
 * A coleta já grava a rodada assim que o status fica pronto (antes do detalhe e
 * das Notas Técnicas, que dependem do portal nacional). Este passo é a reserva:
 * com a marca de `KV_WRITTEN_FILE` igual ao status.json, não grava de novo.
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  const config = kvConfigFromEnv(process.env);
  if (!config) {
    console.log(
      'KV: sem CLOUDFLARE_KV_TOKEN, CLOUDFLARE_ACCOUNT_ID ou KV_NAMESPACE_ID; nada a gravar.'
    );
    return;
  }

  const snapshot = statusSnapshotSchema.parse(
    JSON.parse(readFileSync(join(dataDir, 'status.json'), 'utf8'))
  );
  const summary = summarySchema.parse(
    JSON.parse(readFileSync(join(dataDir, 'summary.json'), 'utf8'))
  );
  const markerPath = process.env.KV_WRITTEN_FILE;
  const marker = markerPath && existsSync(markerPath) ? readFileSync(markerPath, 'utf8') : null;
  if (kvAlreadyWritten(marker, snapshot.generatedAt)) {
    console.log(`KV: rodada de ${snapshot.generatedAt} já gravada pela coleta; nada a fazer.`);
    return;
  }
  const kv = kvRestStore(config);

  const history = await putRound(kv, summary, snapshot, (reason) =>
    console.warn(`KV: histórico gravado inválido (${reason}); recomeçando a janela.`)
  );
  console.log(
    `KV: rodada de ${snapshot.generatedAt} gravada; ${Object.keys(history.segments).length} séries.`
  );
}

main().catch((err: unknown) => {
  console.error(`KV: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
