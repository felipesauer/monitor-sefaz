import { describe, it, expect } from 'vitest';
import { DocumentType, type NotificationEventDTO } from '@monitor-sefaz/contracts';
import { parseNotifierConfig } from '../src/config.js';
import { Notifier } from '../src/Notifier.js';
import { inspect } from 'node:util';
import type { Channel, FetchLike } from '../src/channels/Channel.js';
import { DeliveryError, describeFailures } from '../src/channels/DeliveryError.js';
import { DiscordChannel } from '../src/channels/DiscordChannel.js';

const AT = '2026-07-10T00:00:00.000Z';
const ev = (type: NotificationEventDTO['type']): NotificationEventDTO => ({
  type,
  serviceId: 'NFe:SP',
  occurredAt: AT,
});

describe('parseNotifierConfig', () => {
  it('sem nenhuma var: nenhum canal (notifier vira no-op)', () => {
    const cfg = parseNotifierConfig({});
    expect(cfg.channels).toHaveLength(0);
    expect(cfg.eventFilter).toBeNull();
  });

  it('ativa só os canais cujas vars existem', () => {
    const cfg = parseNotifierConfig({
      NOTIFY_DISCORD_WEBHOOK_URL: 'https://discord/x',
      NOTIFY_WEBHOOK_URL: 'https://meu/hook',
    });
    expect(cfg.channels.map((c) => c.name).sort()).toEqual(['discord', 'webhook']);
  });

  it('ativa Teams e Google Chat pelas próprias vars', () => {
    const cfg = parseNotifierConfig({
      NOTIFY_TEAMS_WEBHOOK_URL: 'https://teams/x',
      NOTIFY_GOOGLE_CHAT_WEBHOOK_URL: 'https://chat/x',
    });
    expect(cfg.channels.map((c) => c.name)).toEqual(['teams', 'google-chat']);
  });

  it('ativa o ntfy pela URL; o token sozinho não ativa', () => {
    expect(parseNotifierConfig({ NOTIFY_NTFY_TOKEN: 'tk' }).channels).toHaveLength(0);
    const cfg = parseNotifierConfig({ NOTIFY_NTFY_URL: 'https://ntfy.sh/meu-topico' });
    expect(cfg.channels.map((c) => c.name)).toEqual(['ntfy']);
  });

  it('Telegram exige token E chat_id (só um não ativa)', () => {
    expect(parseNotifierConfig({ NOTIFY_TELEGRAM_BOT_TOKEN: 'T' }).channels).toHaveLength(0);
    const cfg = parseNotifierConfig({
      NOTIFY_TELEGRAM_BOT_TOKEN: 'T',
      NOTIFY_TELEGRAM_CHAT_ID: '9',
    });
    expect(cfg.channels.map((c) => c.name)).toEqual(['telegram']);
  });

  it('NOTIFY_EVENTS vira filtro; ausente = todos (null)', () => {
    expect(parseNotifierConfig({}).eventFilter).toBeNull();
    const cfg = parseNotifierConfig({ NOTIFY_EVENTS: 'SERVICE_DOWN, CONTINGENCY_ENTERED' });
    expect([...cfg.eventFilter!]).toEqual(['SERVICE_DOWN', 'CONTINGENCY_ENTERED']);
  });

  it('NOTIFY_EVENTS aceita os tipos em qualquer caixa', () => {
    const cfg = parseNotifierConfig({ NOTIFY_EVENTS: 'service_down, Technical_Note' });
    expect([...cfg.eventFilter!]).toEqual(['SERVICE_DOWN', 'TECHNICAL_NOTE']);
    expect(cfg.warnings).toEqual([]);
  });

  it('NOTIFY_EVENTS liga ou desliga o lembrete de Nota Técnica', () => {
    const cfg = parseNotifierConfig({ NOTIFY_EVENTS: 'TECHNICAL_NOTE,technical_note_reminder' });
    expect([...cfg.eventFilter!]).toEqual(['TECHNICAL_NOTE', 'TECHNICAL_NOTE_REMINDER']);
    expect(cfg.warnings).toEqual([]);
    expect(
      parseNotifierConfig({ NOTIFY_EVENTS: 'TECHNICAL_NOTE' }).eventFilter!.has(
        'TECHNICAL_NOTE_REMINDER'
      )
    ).toBe(false);
  });

  it('avisa do tipo desconhecido e segue com os que valem', () => {
    const cfg = parseNotifierConfig({ NOTIFY_EVENTS: 'SERVICE_DOWN,SERVICE_UP' });
    expect([...cfg.eventFilter!]).toEqual(['SERVICE_DOWN']);
    expect(cfg.warnings).toHaveLength(1);
    expect(cfg.warnings![0]).toContain('SERVICE_UP');
  });

  it('avisa quando nenhum tipo do filtro vale: nada vai sair', () => {
    const cfg = parseNotifierConfig({ NOTIFY_EVENTS: 'queda' });
    expect([...cfg.eventFilter!]).toEqual([]);
    expect(cfg.warnings!.join('\n')).toContain('nenhum aviso vai sair');
  });

  it('avisa das variáveis pela metade, sem mostrar o valor', () => {
    const half: [Record<string, string>, string][] = [
      [{ NOTIFY_TELEGRAM_BOT_TOKEN: 'segredo' }, 'NOTIFY_TELEGRAM_CHAT_ID'],
      [{ NOTIFY_TELEGRAM_CHAT_ID: 'segredo' }, 'NOTIFY_TELEGRAM_BOT_TOKEN'],
      [{ NOTIFY_NTFY_TOKEN: 'segredo' }, 'NOTIFY_NTFY_URL'],
      [{ NOTIFY_WEBHOOK_SECRET: 'segredo' }, 'NOTIFY_WEBHOOK_URL'],
    ];
    for (const [env, missing] of half) {
      const { warnings } = parseNotifierConfig(env);
      expect(warnings).toHaveLength(1);
      expect(warnings![0]).toContain(`falta ${missing}`);
      expect(warnings![0]).not.toContain('segredo');
    }
  });

  it.each([
    ['NOTIFY_DISCORD_WEBHOOK_URL', 'discord.com/api/webhooks/1/segredo', 'começa com https://'],
    ['NOTIFY_SLACK_WEBHOOK_URL', '"https://hooks.slack.com/segredo"', 'entre aspas'],
    ['NOTIFY_TEAMS_WEBHOOK_URL', "'https://teams/segredo'", 'entre aspas'],
    ['NOTIFY_GOOGLE_CHAT_WEBHOOK_URL', 'localhost:8080/segredo', 'começa com https://'],
    ['NOTIFY_WEBHOOK_URL', '  ', 'só tem espaços'],
    ['NOTIFY_NTFY_URL', 'ntfy.sh/segredo', 'começa com https://'],
    ['NOTIFY_NTFY_URL', 'https://segredo.ntfy.sh', 'não tem o tópico'],
    ['NOTIFY_NTFY_URL', 'https://segredo.ntfy.sh//', 'não tem o tópico'],
  ])('avisa do endereço errado em %s (%s), sem mostrar o valor', (name, value, problem) => {
    const { warnings } = parseNotifierConfig({ [name]: value });
    expect(warnings).toHaveLength(1);
    expect(warnings![0]).toContain(`${name} `);
    expect(warnings![0]).toContain(problem);
    expect(warnings![0]).not.toContain('segredo');
  });

  it('avisa do NOTIFY_TELEGRAM_CHAT_ID só com espaços, sem mostrar o token', () => {
    const { warnings } = parseNotifierConfig({
      NOTIFY_TELEGRAM_BOT_TOKEN: 'segredo',
      NOTIFY_TELEGRAM_CHAT_ID: '  ',
    });
    expect(warnings).toEqual([
      'NOTIFY_TELEGRAM_CHAT_ID só tem espaços. Nenhum aviso vai sair por esse canal',
    ]);
  });

  it('endereço completo não gera aviso, nem com espaço em volta ou http na rede local', () => {
    const { warnings } = parseNotifierConfig({
      NOTIFY_DISCORD_WEBHOOK_URL: ' https://discord.com/api/webhooks/1/x\n',
      NOTIFY_WEBHOOK_URL: 'http://10.0.0.5:3000/hook',
      NOTIFY_NTFY_URL: 'https://meu.servidor/ntfy/topico/',
      NOTIFY_TELEGRAM_BOT_TOKEN: 'T',
      NOTIFY_TELEGRAM_CHAT_ID: '-100123',
    });
    expect(warnings).toEqual([]);
  });

  it('não repete no aviso uma URL posta por engano no filtro', () => {
    const { warnings } = parseNotifierConfig({
      NOTIFY_EVENTS: 'https://discord.com/api/webhooks/1/segredo',
    });
    expect(warnings!.join()).not.toContain('segredo');
  });

  it('NOTIFY_UFS e NOTIFY_DOCUMENTS viram filtros, em qualquer caixa e com hífen', () => {
    const cfg = parseNotifierConfig({ NOTIFY_UFS: 'mt, MS', NOTIFY_DOCUMENTS: 'nfe,CT-e,nf3E' });
    expect([...cfg.ufFilter!]).toEqual(['MT', 'MS']);
    expect([...cfg.documentFilter!]).toEqual(['NFe', 'CTe', 'NF3e']);
    expect(cfg.warnings).toEqual([]);
    expect(parseNotifierConfig({ NOTIFY_UFS: '', NOTIFY_DOCUMENTS: ' ' })).toMatchObject({
      ufFilter: null,
      documentFilter: null,
      warnings: [],
    });
  });

  it('avisa da UF e do documento que não existem, e segue com os que valem', () => {
    const cfg = parseNotifierConfig({ NOTIFY_UFS: 'MT,XX', NOTIFY_DOCUMENTS: 'NFSe,https://x/y' });
    expect([...cfg.ufFilter!]).toEqual(['MT']);
    expect(cfg.warnings).toEqual([
      'NOTIFY_UFS: "XX" não é a sigla de uma UF e foi ignorado',
      'NOTIFY_DOCUMENTS: "NFSe" não é um documento monitorado e foi ignorado',
      'NOTIFY_DOCUMENTS: um dos valores não é um documento monitorado e foi ignorado',
      'NOTIFY_DOCUMENTS não tem nenhum documento válido: nenhum aviso de serviço vai sair',
    ]);
  });

  it.each(['9h', '09:00', '24', '-1', '9.5'])(
    'avisa que NOTIFY_DIGEST_HOUR=%s desliga o resumo diário',
    (hour) => {
      const { warnings } = parseNotifierConfig({ NOTIFY_DIGEST_HOUR: hour });
      expect(warnings).toHaveLength(1);
      expect(warnings![0]).toContain('NOTIFY_DIGEST_HOUR precisa ser só a hora em UTC');
      expect(warnings![0]).toContain('o resumo diário está desligado');
    }
  );

  it('avisa da hora do resumo com o NOTIFY_EVENTS sem o DAILY_DIGEST', () => {
    const withEvents = (events: string) =>
      parseNotifierConfig({ NOTIFY_DIGEST_HOUR: '12', NOTIFY_EVENTS: events }).warnings!;
    expect(withEvents('SERVICE_DOWN')).toEqual([
      'NOTIFY_DIGEST_HOUR está definida, mas NOTIFY_EVENTS não tem DAILY_DIGEST: ' +
        'o resumo diário não vai sair',
    ]);
    expect(withEvents('service_down,daily_digest')).toEqual([]);
    expect(withEvents('')).toEqual([]);
  });

  it('configuração certa (ou vazia, como o Actions manda) não gera aviso', () => {
    expect(parseNotifierConfig({}).warnings).toEqual([]);
    const cfg = parseNotifierConfig({
      NOTIFY_TELEGRAM_BOT_TOKEN: '',
      NOTIFY_NTFY_TOKEN: '',
      NOTIFY_EVENTS: '',
      NOTIFY_DIGEST_HOUR: '',
    });
    expect(cfg.warnings).toEqual([]);
    expect(cfg.eventFilter).toBeNull();
  });
});

/** Canal fake que registra os eventos recebidos (ou falha, se `fail`). */
function fakeChannel(name: string, received: NotificationEventDTO[], fail = false): Channel {
  return {
    name,
    send: async (e) => {
      if (fail) throw new Error(`${name} caiu`);
      received.push(e);
    },
  };
}

describe('Notifier', () => {
  it('sem canais: notify é no-op', async () => {
    const n = new Notifier({ channels: [], eventFilter: null });
    expect(n.enabled).toBe(false);
    await expect(n.notify([ev('SERVICE_DOWN')])).resolves.toEqual({ sent: 0, failed: 0 });
  });

  it('faz fan-out eventos × canais', async () => {
    const a: NotificationEventDTO[] = [];
    const b: NotificationEventDTO[] = [];
    const n = new Notifier({
      channels: [fakeChannel('a', a), fakeChannel('b', b)],
      eventFilter: null,
    });
    const res = await n.notify([ev('SERVICE_DOWN'), ev('SERVICE_RECOVERED')]);
    expect(res).toEqual({ sent: 4, failed: 0 }); // 2 eventos × 2 canais
    expect(a).toHaveLength(2);
    expect(b).toHaveLength(2);
  });

  it('um canal que falha não impede os demais', async () => {
    const ok: NotificationEventDTO[] = [];
    const n = new Notifier({
      channels: [fakeChannel('bad', [], true), fakeChannel('ok', ok)],
      eventFilter: null,
    });
    const res = await n.notify([ev('SERVICE_DOWN')]);
    expect(res).toEqual({
      sent: 1,
      failed: 1,
      failures: [{ channel: 'bad', reason: 'falha no envio', events: 1 }],
      undelivered: [{ event: ev('SERVICE_DOWN'), channels: ['bad'] }],
    });
    expect(ok).toHaveLength(1); // o canal bom entregou apesar do outro falhar
  });

  it('aplica o filtro de tipos de evento', async () => {
    const got: NotificationEventDTO[] = [];
    const n = new Notifier({
      channels: [fakeChannel('a', got)],
      eventFilter: new Set(['SERVICE_DOWN']),
    });
    await n.notify([ev('SERVICE_DOWN'), ev('SERVICE_RECOVERED'), ev('DAILY_DIGEST')]);
    expect(got.map((e) => e.type)).toEqual(['SERVICE_DOWN']);
  });
});

describe('filtro por UF e documento', () => {
  const service = (document: keyof typeof DocumentType, uf: string): NotificationEventDTO => ({
    ...ev('SERVICE_DOWN'),
    serviceId: `${document}:${uf}`,
    uf,
    document: DocumentType[document],
  });
  const passing = async (env: Record<string, string>, events: NotificationEventDTO[]) => {
    const got: NotificationEventDTO[] = [];
    const config = { ...parseNotifierConfig(env), channels: [fakeChannel('a', got)] };
    await new Notifier(config).notify(events);
    return got.map((e) => e.serviceId ?? e.type);
  };
  const events = [
    service('NFe', 'MT'),
    service('CTe', 'MT'),
    service('NFe', 'SP'),
    service('CTe', 'SP'),
  ];

  it('os dois juntos deixam passar só a UF e o documento pedidos', async () => {
    expect(await passing({ NOTIFY_UFS: 'MT', NOTIFY_DOCUMENTS: 'NFe' }, events)).toEqual([
      'NFe:MT',
    ]);
    expect(await passing({ NOTIFY_UFS: 'MT' }, events)).toEqual(['NFe:MT', 'CTe:MT']);
    expect(await passing({ NOTIFY_DOCUMENTS: 'CTe' }, events)).toEqual(['CTe:MT', 'CTe:SP']);
    expect(await passing({}, events)).toHaveLength(4);
  });

  it('o que não é de um serviço passa sempre', async () => {
    const others: NotificationEventDTO[] = [
      { type: 'DAILY_DIGEST', occurredAt: AT },
      { type: 'COLLECTION_STALE', occurredAt: AT },
      { type: 'TECHNICAL_NOTE', occurredAt: AT, payload: { document: 'BPe' } },
      { type: 'NFSE_DOWN', serviceId: 'NFSe:sefin', occurredAt: AT },
    ];
    expect(await passing({ NOTIFY_UFS: 'MT', NOTIFY_DOCUMENTS: 'NFe' }, others)).toHaveLength(4);
  });

  it('NOTIFY_DOCUMENTS vale para as paradas do SVRS, pelos documentos delas', async () => {
    const outage = (type: NotificationEventDTO['type'], documents: unknown) => ({
      type,
      occurredAt: AT,
      payload: { documents },
    });
    const outages: NotificationEventDTO[] = [
      outage('MAINTENANCE_ANNOUNCED', ['NFe', 'NFCe']),
      outage('MAINTENANCE_CHANGED', ['CTe']),
      outage('MAINTENANCE_ANNOUNCED', ['MDFe']),
    ];
    const kept = async (env: Record<string, string>) => {
      const got: NotificationEventDTO[] = [];
      const config = { ...parseNotifierConfig(env), channels: [fakeChannel('a', got)] };
      await new Notifier(config).notify(outages);
      return got.map((e) => e.payload?.documents);
    };
    expect(await kept({ NOTIFY_DOCUMENTS: 'NFCe' })).toEqual([['NFe', 'NFCe']]);
    expect(await kept({ NOTIFY_DOCUMENTS: 'CT-e,MDFe' })).toEqual([['CTe'], ['MDFe']]);
    // A UF não conta: a parada é do SVRS, e não de um estado.
    expect(await kept({ NOTIFY_UFS: 'MT' })).toHaveLength(3);
    expect(await kept({ NOTIFY_EVENTS: 'MAINTENANCE_CHANGED' })).toEqual([['CTe']]);
    // Sem a lista de documentos, passa: não há como filtrar.
    const got: NotificationEventDTO[] = [];
    const config = {
      ...parseNotifierConfig({ NOTIFY_DOCUMENTS: 'NFe' }),
      channels: [fakeChannel('a', got)],
    };
    await new Notifier(config).notify([outage('MAINTENANCE_ANNOUNCED', 'NFe')]);
    expect(got).toHaveLength(1);
  });

  it('o pendente de antes de o filtro mudar também é filtrado', async () => {
    const got: NotificationEventDTO[] = [];
    const config = {
      ...parseNotifierConfig({ NOTIFY_UFS: 'MT' }),
      channels: [fakeChannel('a', got)],
    };
    await new Notifier(config).notify([], [{ event: service('NFe', 'SP'), channels: ['a'] }]);
    expect(got).toEqual([]);
  });
});

describe('motivo da falha', () => {
  const secret = 'https://discord.com/api/webhooks/123/SEGREDO';
  const noSleep = async (): Promise<void> => {};
  const notifyWith = (env: Record<string, string>, fetchImpl?: FetchLike) =>
    new Notifier(parseNotifierConfig(env, { fetchImpl, sleep: noSleep })).notify([
      ev('SERVICE_DOWN'),
    ]);

  it('diz o canal e o código HTTP', async () => {
    const res = await notifyWith({ NOTIFY_DISCORD_WEBHOOK_URL: secret }, async () => ({
      ok: false,
      status: 404,
    }));
    expect(res.failures).toEqual([
      { channel: 'discord', reason: 'HTTP 404', status: 404, events: 1 },
    ]);
    expect(describeFailures(res)).toEqual(['discord: HTTP 404 (1 aviso)']);
  });

  it('a URL e o token não aparecem, nem com o erro do fetch trazendo os dois', async () => {
    const results = [
      await notifyWith({ NOTIFY_DISCORD_WEBHOOK_URL: secret }, async (url) => {
        throw Object.assign(new Error(`falhou em ${url}`), { cause: { code: 'ENOTFOUND' } });
      }),
      await notifyWith(
        { NOTIFY_TELEGRAM_BOT_TOKEN: '1:SEGREDO', NOTIFY_TELEGRAM_CHAT_ID: '9' },
        async (url) => {
          throw new Error(url);
        }
      ),
      // Sem o https://: o fetch de verdade citaria a URL inteira no erro.
      await notifyWith({ NOTIFY_SLACK_WEBHOOK_URL: 'hooks.slack.com/services/SEGREDO' }),
    ];
    expect(results.flatMap(describeFailures)).toEqual([
      'discord: erro de rede (ENOTFOUND) (1 aviso)',
      'telegram: erro de rede (1 aviso)',
      'slack: URL inválida (1 aviso)',
    ]);
    expect(JSON.stringify(results)).not.toContain('SEGREDO');
  });

  it('o erro de um canal usado direto também não traz a URL', async () => {
    const error: Error = await new DiscordChannel('discord.com/api/webhooks/1/SEGREDO', {
      sleep: noSleep,
    })
      .send(ev('SERVICE_DOWN'))
      .then(
        () => new Error('devia falhar'),
        (e: Error) => e
      );
    expect(error).toBeInstanceOf(DeliveryError);
    expect(inspect(error)).not.toContain('SEGREDO');
  });

  it('o canal próprio que lança um erro qualquer não vaza a mensagem dele', async () => {
    const own: Channel = {
      name: 'meu',
      send: async () => {
        throw new Error('POST https://meu/SEGREDO falhou');
      },
    };
    const res = await new Notifier({ channels: [own], eventFilter: null }).notify([
      ev('SERVICE_DOWN'),
      ev('SERVICE_RECOVERED'),
    ]);
    expect(describeFailures(res)).toEqual(['meu: falha no envio (2 avisos)']);
  });

  it('o erro de configuração do ntfy chega ao log', async () => {
    const res = await notifyWith({ NOTIFY_NTFY_URL: 'SEGREDO' });
    expect(describeFailures(res)).toEqual(['ntfy: NOTIFY_NTFY_URL não é uma URL válida (1 aviso)']);
  });
});
