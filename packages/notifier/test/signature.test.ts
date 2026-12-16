import { createHmac } from 'node:crypto';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { describe, expect, it } from 'vitest';
import type { FetchLike } from '../src/channels/Channel.js';
import { WebhookChannel } from '../src/channels/WebhookChannel.js';
import { parseNotifierConfig } from '../src/config.js';
import {
  signWebhookBody,
  verifyWebhookSignature,
  WEBHOOK_SIGNATURE_HEADER,
  WEBHOOK_TIMESTAMP_HEADER,
} from '../src/signature.js';

const SECRET = 'segredo-de-teste';
const NOW_MS = 1_784_000_000_000; // fixo, para o timestamp ser previsível
const NOW_S = Math.floor(NOW_MS / 1000);

const event: NotificationEventDTO = {
  type: 'SERVICE_DOWN',
  serviceId: 'NFe:SP',
  uf: 'SP',
  previousState: 'OPERATIONAL',
  currentState: 'DOWN',
  cStat: 109,
  occurredAt: '2026-07-10T00:00:00.000Z',
};

function capturingFetch(statuses: number[] = [200]): {
  fetch: FetchLike;
  calls: Array<{ headers: Record<string, string>; body: string }>;
} {
  const calls: Array<{ headers: Record<string, string>; body: string }> = [];
  let i = 0;
  const fetch: FetchLike = async (_url, init) => {
    calls.push({ headers: init.headers, body: init.body });
    const s = statuses[Math.min(i, statuses.length - 1)]!;
    i += 1;
    return { ok: s >= 200 && s < 300, status: s };
  };
  return { fetch, calls };
}

describe('signWebhookBody', () => {
  it('bate com um HMAC-SHA256 de `${timestamp}.${corpo}` calculado à parte', async () => {
    const body = '{"a":1}';
    const expected = createHmac('sha256', SECRET).update(`${NOW_S}.${body}`).digest('hex');
    expect(await signWebhookBody(SECRET, body, NOW_S)).toBe(`sha256=${expected}`);
  });
});

describe('verifyWebhookSignature', () => {
  const body = JSON.stringify(event);
  const now = (): number => NOW_MS;

  it('aceita uma assinatura válida e recente', async () => {
    const sig = await signWebhookBody(SECRET, body, NOW_S - 10);
    expect(await verifyWebhookSignature(SECRET, body, String(NOW_S - 10), sig, { now })).toBe(true);
  });

  it('recusa corpo alterado, segredo errado ou assinatura ausente', async () => {
    const sig = await signWebhookBody(SECRET, body, NOW_S);
    const ts = String(NOW_S);
    expect(await verifyWebhookSignature(SECRET, `${body} `, ts, sig, { now })).toBe(false);
    expect(await verifyWebhookSignature('outro', body, ts, sig, { now })).toBe(false);
    expect(await verifyWebhookSignature(SECRET, body, ts, null, { now })).toBe(false);
    expect(await verifyWebhookSignature(SECRET, body, 'abc', sig, { now })).toBe(false);
  });

  it('recusa timestamp fora da tolerância (reenvio antigo)', async () => {
    const old = NOW_S - 301;
    const sig = await signWebhookBody(SECRET, body, old);
    expect(await verifyWebhookSignature(SECRET, body, String(old), sig, { now })).toBe(false);
    expect(
      await verifyWebhookSignature(SECRET, body, String(old), sig, { now, toleranceS: 600 })
    ).toBe(true);
  });
});

describe('WebhookChannel com segredo', () => {
  it('envia os headers de assinatura, verificáveis com o corpo cru', async () => {
    const { fetch, calls } = capturingFetch();
    await new WebhookChannel(
      'https://meu/hook',
      { fetchImpl: fetch, now: () => NOW_MS },
      SECRET
    ).send(event);
    const { headers, body } = calls[0]!;
    expect(headers[WEBHOOK_TIMESTAMP_HEADER]).toBe(String(NOW_S));
    expect(headers[WEBHOOK_SIGNATURE_HEADER]).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(headers['Content-Type']).toBe('application/json');
    expect(
      await verifyWebhookSignature(
        SECRET,
        body,
        headers[WEBHOOK_TIMESTAMP_HEADER],
        headers[WEBHOOK_SIGNATURE_HEADER],
        { now: () => NOW_MS }
      )
    ).toBe(true);
  });

  it('repete a mesma assinatura na retentativa', async () => {
    const { fetch, calls } = capturingFetch([500, 200]);
    await new WebhookChannel(
      'https://meu/hook',
      { fetchImpl: fetch, now: () => NOW_MS, sleep: async () => {} },
      SECRET
    ).send(event);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.headers[WEBHOOK_SIGNATURE_HEADER]).toBe(
      calls[0]!.headers[WEBHOOK_SIGNATURE_HEADER]
    );
  });

  it('sem segredo, sai sem headers de assinatura', async () => {
    const { fetch, calls } = capturingFetch();
    await new WebhookChannel('https://meu/hook', { fetchImpl: fetch }).send(event);
    expect(calls[0]!.headers[WEBHOOK_SIGNATURE_HEADER]).toBeUndefined();
  });

  it('parseNotifierConfig liga a assinatura com NOTIFY_WEBHOOK_SECRET', async () => {
    const { fetch, calls } = capturingFetch();
    const { channels } = parseNotifierConfig(
      { NOTIFY_WEBHOOK_URL: 'https://meu/hook', NOTIFY_WEBHOOK_SECRET: SECRET },
      { fetchImpl: fetch }
    );
    await channels[0]!.send(event);
    expect(calls[0]!.headers[WEBHOOK_SIGNATURE_HEADER]).toMatch(/^sha256=/);
  });
});
