import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { statusSnapshotSchema, summarySchema } from '@monitor-sefaz/contracts';
import { kvRestStore, putRound } from './kvHistory.js';

/**
 * Leva a rodada recém-coletada para o KV do Worker: o `summary.json` e o
 * `status.json` prontos para servir e o histórico compacto com o snapshot
 * acrescentado, tudo numa única chave (uma escrita por coleta). Roda no
 * `collect.yml` logo depois da coleta.
 *
 * Sem as três variáveis (num fork, por exemplo), não faz nada e sai com 0: o
 * histórico do KV é um extra, a coleta e o Pages não dependem dele.
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  const token = process.env.CLOUDFLARE_KV_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const namespaceId = process.env.KV_NAMESPACE_ID;
  if (!token || !accountId || !namespaceId) {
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
  const kv = kvRestStore({ accountId, namespaceId, token });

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
