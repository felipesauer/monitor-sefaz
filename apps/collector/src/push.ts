import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { notificationEventSchema } from '@monitor-sefaz/contracts';
import { generateVAPIDKeys, sendNotification, setVapidDetails, WebPushError } from 'web-push';
import { deliverPush, ensureVapidKeys, kvPushStore } from './webPush.js';

/**
 * Avisos no navegador: lê as transições que a coleta deixou em
 * `PUSH_EVENTS_FILE` e as entrega a quem assinou cada UF. Roda no `collect.yml`
 * depois da gravação no KV.
 *
 * As chaves VAPID vêm de `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`, se existirem;
 * senão, do KV (`push:vapid`), gerado aqui na primeira vez. O Worker entrega a
 * pública ao site (`GET /push/key`), então ninguém precisa copiar chave.
 *
 * Sem o token do KV (num fork, por exemplo), não faz nada e sai com 0: os
 * avisos são um extra.
 */
async function main(): Promise<void> {
  const eventsFile = resolve(process.argv[2] ?? process.env.PUSH_EVENTS_FILE ?? '');
  const token = process.env.CLOUDFLARE_KV_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const namespaceId = process.env.KV_NAMESPACE_ID;
  if (!token || !accountId || !namespaceId) {
    console.log('Push: sem acesso ao KV; nada a enviar.');
    return;
  }
  const store = kvPushStore({ accountId, namespaceId, token });

  // A chave tem de existir antes do primeiro aviso: é com ela que o site assina.
  let publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  let privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  if (!publicKey || !privateKey) {
    const keys = await ensureVapidKeys(store, generateVAPIDKeys);
    if (keys.created) console.log('Push: chaves VAPID geradas e guardadas no KV.');
    ({ publicKey, privateKey } = keys);
  }

  if (!existsSync(eventsFile)) {
    console.log('Push: a coleta não deixou eventos; nada a enviar.');
    return;
  }

  const events = notificationEventSchema
    .array()
    .parse(JSON.parse(readFileSync(eventsFile, 'utf8')));
  const subject =
    process.env.VAPID_SUBJECT?.trim() ||
    `https://github.com/${process.env.GITHUB_REPOSITORY ?? 'felipesauer/monitor-sefaz'}`;
  setVapidDetails(subject, publicKey, privateKey);

  const result = await deliverPush(
    events,
    store,
    async (subscription, payload) => {
      try {
        const res = await sendNotification(subscription, payload, {
          // Aviso de queda velho não ajuda: depois de 1 h o serviço de push descarta.
          TTL: 3600,
          urgency: 'high',
          timeout: 10_000,
        });
        return res.statusCode;
      } catch (err) {
        if (err instanceof WebPushError) return err.statusCode;
        throw err;
      }
    },
    (line) => console.warn(line)
  );
  console.log(
    `Push: ${result.subscriptions} assinaturas, ${result.sent} avisos entregues, ` +
      `${result.failed} falharam, ${result.removed} assinaturas vencidas ou inválidas apagadas, ` +
      `${result.unread} assinaturas não lidas.`
  );
}

main().catch((err: unknown) => {
  console.error(`Push: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
