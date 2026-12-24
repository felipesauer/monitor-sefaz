import { describe, expect, it } from 'vitest';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { parseNotifierConfig } from '../src/config.js';
import { Notifier } from '../src/Notifier.js';
import { toDiscordPayload } from '../src/format/discord.js';
import { toGoogleChatPayload } from '../src/format/googleChat.js';
import { toNtfyPayload } from '../src/format/ntfy.js';
import { toSlackPayload } from '../src/format/slack.js';
import { toTeamsPayload } from '../src/format/teams.js';
import { toTelegramPayload } from '../src/format/telegram.js';

const AT = '2026-12-23T12:00:00.000Z';
const URL = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=JtWH/2b4Vk0=&v=1';

const note = (title: string, link: unknown): NotificationEventDTO => ({
  type: 'TECHNICAL_NOTE',
  occurredAt: AT,
  payload: { title, link, document: 'NFe' },
});

/** O texto que cada canal manda para o evento, sem o título e sem a linha da hora. */
const texts = (event: NotificationEventDTO): Record<string, string> => ({
  discord: toDiscordPayload(event).embeds[0]!.description,
  slack: toSlackPayload(event).attachments[0]!.text,
  telegram: toTelegramPayload(event, '1').text.split('\n').slice(1, -1).join('\n'),
  teams: toTeamsPayload(event)
    .attachments[0]!.content.body.slice(1, -1)
    .map((block) => block.text)
    .join('\n'),
  'google-chat': toGoogleChatPayload(event).text.split('\n').slice(1, -1).join('\n'),
  ntfy: toNtfyPayload(event, 't').message.split('\n').slice(0, -1).join('\n'),
});

describe('link da publicação', () => {
  it('vai em todos os canais de texto, na marcação de cada um', () => {
    const title = 'NT 2025.002 <v1.30> & anexo';
    const escaped = '[NF-e] NT 2025.002 &lt;v1.30&gt; &amp; anexo';
    const escapedUrl = URL.replace('&', '&amp;');
    expect(texts(note(title, URL))).toEqual({
      discord: `[NF-e] ${title}\n[Abrir a publicação](${URL})`,
      slack: `${escaped}\n<${escapedUrl}|Abrir a publicação>`,
      telegram: `${escaped}\n<a href="${escapedUrl}">Abrir a publicação</a>`,
      teams: `[NF-e] ${title}\n[Abrir a publicação](${URL})`,
      'google-chat': `[NF-e] ${title}\n<${URL}|Abrir a publicação>`,
      ntfy: `[NF-e] ${title}\n${URL}`,
    });
    expect(toNtfyPayload(note(title, URL), 't').click).toBe(URL);
  });

  it('título com marcação de link não vira um link para outro lugar', () => {
    const t = texts(note('[Abrir](https://x.example) <https://x.example|Abrir>', URL));
    const tail = `\n[Abrir a publicação](${URL})`;
    expect(t.discord).toBe(`[NF-e] [Abrir] (https://x.example) <https://x.example|Abrir>${tail}`);
    expect(t.teams).toBe(t.discord);
    expect(t['google-chat']).toContain('[Abrir](https://x.example) ‹https://x.example|Abrir>\n<');
  });

  it('a publicação oficial leva o link; os outros eventos, não', () => {
    const publication: NotificationEventDTO = {
      type: 'OFFICIAL_PUBLICATION',
      occurredAt: AT,
      payload: { title: 'Ajuste SINIEF 12/2026', category: 'legislation', link: URL },
    };
    for (const text of Object.values(texts(publication))) expect(text).toContain('conteudo=JtWH');
    const digest: NotificationEventDTO = { ...publication, type: 'DAILY_DIGEST' };
    for (const text of Object.values(texts(digest))) expect(text).not.toContain('http');
  });

  it.each([null, undefined, 42, '', '/portal/x.pdf', 'javascript:alert(1)', 'ftp://x/y'])(
    'link que não é http nem https (%s) fica de fora',
    (link) => {
      for (const text of Object.values(texts(note('NT 1', link)))) expect(text).toBe('[NF-e] NT 1');
      expect(toNtfyPayload(note('NT 1', link), 't')).not.toHaveProperty('click');
    }
  );

  it('os caracteres da URL não fecham a marcação do link', () => {
    const t = texts(note('NT 1', 'https://x.gov.br/a (1)|"b"<c>.pdf'));
    expect(t.discord).toContain('(https://x.gov.br/a%20%281%29|%22b%22%3Cc%3E.pdf)');
    expect(t.teams).toBe(t.discord);
    expect(t.slack).toContain('<https://x.gov.br/a%20(1)%7C%22b%22%3Cc%3E.pdf|Abrir');
    expect(t['google-chat']).toBe(t.slack);
    expect(t.telegram).toContain('href="https://x.gov.br/a%20(1)|%22b%22%3Cc%3E.pdf"');
  });

  it('numa mensagem com várias, cada uma tem o seu link, e o ntfy não escolhe um', async () => {
    const bodies: string[] = [];
    const notifier = new Notifier(
      parseNotifierConfig(
        { NOTIFY_NTFY_URL: 'https://ntfy.sh/t', NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord/x' },
        {
          fetchImpl: async (_url, init) => {
            bodies.push(init.body);
            return { ok: true, status: 200 };
          },
        }
      )
    );
    await notifier.notify([note('NT 1', 'https://x/1'), note('NT 2', 'https://x/2')]);
    expect(bodies).toHaveLength(2);
    const [discord, ntfy] = bodies.map((b) => JSON.parse(b));
    expect(discord.embeds[0].description).toBe(
      '[NF-e] NT 1\n[Abrir a publicação](https://x/1)\n[NF-e] NT 2\n[Abrir a publicação](https://x/2)'
    );
    expect(ntfy.message).toBe(
      '[NF-e] NT 1\nhttps://x/1\n[NF-e] NT 2\nhttps://x/2\n23/12, 09:00 (Brasília)'
    );
    expect(ntfy).not.toHaveProperty('click');
  });
});
