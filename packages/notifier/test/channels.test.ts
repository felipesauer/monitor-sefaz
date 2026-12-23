import { describe, it, expect } from 'vitest';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { postJson, type FetchLike } from '../src/channels/Channel.js';
import { DiscordChannel } from '../src/channels/DiscordChannel.js';
import { WebhookChannel } from '../src/channels/WebhookChannel.js';
import { TelegramChannel } from '../src/channels/TelegramChannel.js';
import { TeamsChannel } from '../src/channels/TeamsChannel.js';
import { NtfyChannel } from '../src/channels/NtfyChannel.js';
import { GoogleChatChannel } from '../src/channels/GoogleChatChannel.js';

const AT = '2026-07-10T00:00:00.000Z';
const event: NotificationEventDTO = {
  type: 'SERVICE_DOWN',
  serviceId: 'NFe:SP',
  uf: 'SP',
  previousState: 'OPERATIONAL',
  currentState: 'DOWN',
  cStat: 109,
  occurredAt: AT,
};

const noSleep = async (): Promise<void> => {};

/** Fetch fake que registra as chamadas e responde conforme uma sequência. */
function recordingFetch(statuses: Array<number | 'throw'>): {
  fetch: FetchLike;
  calls: Array<{ url: string; body: string; headers: Record<string, string> }>;
} {
  const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = [];
  let i = 0;
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, body: init.body, headers: init.headers });
    const s = statuses[Math.min(i, statuses.length - 1)];
    i += 1;
    if (s === 'throw') throw new Error('rede caiu');
    return { ok: s >= 200 && s < 300, status: s };
  };
  return { fetch, calls };
}

describe('postJson (entrega robusta)', () => {
  it('sucesso na 1ª tentativa não faz retry', async () => {
    const { fetch, calls } = recordingFetch([200]);
    await postJson('https://x', { a: 1 }, { fetchImpl: fetch, sleep: noSleep });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toBe('{"a":1}');
  });

  it('tenta 1 retry e tem sucesso após falha transitória', async () => {
    const { fetch, calls } = recordingFetch(['throw', 200]);
    await postJson('https://x', {}, { fetchImpl: fetch, sleep: noSleep });
    expect(calls).toHaveLength(2);
  });

  it('lança após as 2 tentativas falharem (HTTP 500)', async () => {
    const { fetch, calls } = recordingFetch([500, 500]);
    await expect(postJson('https://x', {}, { fetchImpl: fetch, sleep: noSleep })).rejects.toThrow(
      /HTTP 500/
    );
    expect(calls).toHaveLength(2);
  });

  it('respeita o timeout por tentativa', async () => {
    const hang: FetchLike = () => new Promise(() => {}); // nunca resolve
    await expect(
      postJson('https://x', {}, { fetchImpl: hang, sleep: noSleep, timeoutMs: 5 })
    ).rejects.toThrow(/timeout/);
  });
});

describe('canais', () => {
  it('DiscordChannel envia embed para a URL do webhook', async () => {
    const { fetch, calls } = recordingFetch([204]);
    await new DiscordChannel('https://discord/webhook', {
      fetchImpl: fetch,
      sleep: noSleep,
    }).send(event);
    expect(calls[0]!.url).toBe('https://discord/webhook');
    expect(JSON.parse(calls[0]!.body)).toHaveProperty('embeds');
  });

  it('WebhookChannel envia o evento cru', async () => {
    const { fetch, calls } = recordingFetch([200]);
    await new WebhookChannel('https://meu/hook', {
      fetchImpl: fetch,
      sleep: noSleep,
    }).send(event);
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ type: 'SERVICE_DOWN', serviceId: 'NFe:SP' });
  });

  it('TelegramChannel deriva a URL do token e inclui chat_id no corpo', async () => {
    const { fetch, calls } = recordingFetch([200]);
    await new TelegramChannel('BOT:TOKEN', '999', {
      fetchImpl: fetch,
      sleep: noSleep,
    }).send(event);
    expect(calls[0]!.url).toBe('https://api.telegram.org/botBOT:TOKEN/sendMessage');
    expect(JSON.parse(calls[0]!.body).chat_id).toBe('999');
  });

  it('TeamsChannel envia um Adaptive Card para o webhook do fluxo', async () => {
    const { fetch, calls } = recordingFetch([202]);
    await new TeamsChannel('https://prod.westus.logic.azure.com/workflows/x', {
      fetchImpl: fetch,
      sleep: noSleep,
    }).send(event);
    expect(calls[0]!.url).toBe('https://prod.westus.logic.azure.com/workflows/x');
    const body = JSON.parse(calls[0]!.body);
    expect(body.type).toBe('message');
    expect(body.attachments[0].contentType).toBe('application/vnd.microsoft.card.adaptive');
  });

  it('GoogleChatChannel envia o texto para o webhook do espaço', async () => {
    const { fetch, calls } = recordingFetch([200]);
    await new GoogleChatChannel('https://chat.googleapis.com/v1/spaces/X/messages?key=k', {
      fetchImpl: fetch,
      sleep: noSleep,
    }).send(event);
    expect(calls[0]!.url).toBe('https://chat.googleapis.com/v1/spaces/X/messages?key=k');
    expect(JSON.parse(calls[0]!.body).text).toContain('NFe:SP: OPERATIONAL → DOWN');
  });
});

describe('NtfyChannel', () => {
  const send = async (url: string, token?: string) => {
    const { fetch, calls } = recordingFetch([200]);
    await new NtfyChannel(url, { fetchImpl: fetch, sleep: noSleep }, token).send(event);
    return calls[0]!;
  };

  it('publica em JSON na raiz do servidor, com o tópico no corpo', async () => {
    const call = await send('https://ntfy.sh/meu-topico');
    expect(call.url).toBe('https://ntfy.sh/');
    expect(JSON.parse(call.body)).toMatchObject({ topic: 'meu-topico', priority: 4 });
    expect((await send('http://10.0.0.5:8080/alertas/')).url).toBe('http://10.0.0.5:8080/');
    expect((await send('https://exemplo.org/ntfy/alertas')).url).toBe('https://exemplo.org/ntfy/');
  });

  it('só manda Authorization quando há token', async () => {
    expect((await send('https://ntfy.sh/t')).headers).not.toHaveProperty('Authorization');
    expect((await send('https://ntfy.sh/t', 'tk_abc')).headers.Authorization).toBe('Bearer tk_abc');
  });

  it('URL ou token inválido falha no envio, sem mostrar o valor', async () => {
    const cases: [string, string | undefined, string][] = [
      ['segredo', undefined, 'NOTIFY_NTFY_URL não é uma URL válida'],
      ['https://ntfy.sh/', undefined, 'NOTIFY_NTFY_URL precisa terminar no tópico'],
      ['https://eu:segredo@ntfy.sh/t', undefined, 'use NOTIFY_NTFY_TOKEN'],
      ['https://ntfy.sh/t', 'segredo\nx', 'NOTIFY_NTFY_TOKEN tem espaço'],
    ];
    for (const [url, token, message] of cases) {
      const error = await send(url, token).then(
        () => null,
        (e: Error) => e
      );
      expect(error?.message).toContain(message);
      expect(error?.message).not.toContain('segredo');
    }
  });
});
