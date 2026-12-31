import { DocumentType } from '@monitor-sefaz/catalog';
import { describe, it, expect } from 'vitest';
import type { NotificationEventDTO } from '@monitor-sefaz/contracts';
import { toDiscordPayload } from '../src/format/discord.js';
import { toSlackPayload } from '../src/format/slack.js';
import { toTelegramPayload } from '../src/format/telegram.js';
import { toTeamsPayload } from '../src/format/teams.js';
import { toGoogleChatPayload } from '../src/format/googleChat.js';
import { toNtfyPayload } from '../src/format/ntfy.js';
import { describeEvent } from '../src/format/labels.js';
import { utf8Bytes } from '../src/format/text.js';
import { buildDigestEvent, type DigestService } from '../src/digest.js';

const AT = '2026-07-10T00:00:00.000Z';
/** `AT` em Brasília, a última linha das mensagens de texto. */
const WHEN = '09/07, 21:00 (Brasília)';

const down: NotificationEventDTO = {
  type: 'SERVICE_DOWN',
  serviceId: 'NFe:SP',
  uf: 'SP',
  previousState: 'OPERATIONAL',
  currentState: 'DOWN',
  cStat: 109,
  source: 'svrs',
  occurredAt: AT,
};

const degraded: NotificationEventDTO = {
  type: 'SOURCE_DEGRADED',
  source: 'availability',
  occurredAt: AT,
};

describe('formatters', () => {
  describe('Discord', () => {
    it('gera um embed com título, descrição, cor e timestamp', () => {
      const p = toDiscordPayload(down);
      expect(p.embeds).toHaveLength(1);
      expect(p.embeds[0]!.title).toContain('fora do ar');
      expect(p.embeds[0]!.description).toBe('NF-e fora do ar em SP');
      expect(p.embeds[0]!.color).toBe(0xe4_3f_52); // vermelho DOWN
      expect(p.embeds[0]!.timestamp).toBe(AT);
      expect(p.embeds[0]!.footer?.text).toBe('fonte: svrs');
    });

    it('descreve SOURCE_DEGRADED pela fonte, sem exigir serviceId', () => {
      const p = toDiscordPayload(degraded);
      expect(p.embeds[0]!.description).toContain('availability');
    });
  });

  describe('Slack', () => {
    it('gera attachment com cor hex e ts em epoch', () => {
      const p = toSlackPayload(down);
      expect(p.attachments[0]!.color).toBe('#e43f52');
      expect(p.attachments[0]!.text).toBe('NF-e fora do ar em SP');
      expect(p.attachments[0]!.ts).toBe(Math.floor(Date.parse(AT) / 1000));
    });
  });

  describe('Teams', () => {
    it('gera um Adaptive Card com título em destaque, descrição e hora de Brasília', () => {
      const p = toTeamsPayload(down);
      const card = p.attachments[0]!.content;
      expect(card.type).toBe('AdaptiveCard');
      expect(card.version).toBe('1.4');
      expect(card.body[0]).toMatchObject({
        text: '🔴 Serviço fora do ar',
        weight: 'Bolder',
        color: 'Attention',
      });
      expect(card.body[1]!.text).toBe('NF-e fora do ar em SP');
      // 00:00 UTC de 10/07 são 21:00 de 09/07 em Brasília.
      expect(card.body[2]!.text).toBe('09/07, 21:00 (Brasília)');
    });

    it('usa a cor do tema mais próxima de cada evento', () => {
      const color = (type: NotificationEventDTO['type']) =>
        toTeamsPayload({ ...down, type }).attachments[0]!.content.body[0]!.color;
      expect(color('SERVICE_RECOVERED')).toBe('Good');
      expect(color('CONTINGENCY_ENTERED')).toBe('Warning');
      expect(color('TECHNICAL_NOTE')).toBe('Accent');
    });

    it('sem data válida, deixa a linha da hora de fora', () => {
      const p = toTeamsPayload({ ...down, occurredAt: 'ontem' });
      expect(p.attachments[0]!.content.body).toHaveLength(2);
    });
  });

  describe('ntfy', () => {
    it('queda vai com prioridade alta; volta e o resto, com a normal', () => {
      expect(toNtfyPayload(down, 'meu-topico')).toEqual({
        topic: 'meu-topico',
        title: '🔴 Serviço fora do ar',
        message: 'NF-e fora do ar em SP\n09/07, 21:00 (Brasília)',
        priority: 4,
      });
      expect(toNtfyPayload({ ...down, type: 'SERVICE_RECOVERED' }, 't').priority).toBe(3);
      expect(toNtfyPayload(degraded, 't').priority).toBe(3);
    });
  });

  describe('Google Chat', () => {
    it('gera texto com o título em negrito e a descrição', () => {
      expect(toGoogleChatPayload(down)).toEqual({
        text: '*🔴 Serviço fora do ar*\nNF-e fora do ar em SP\n09/07, 21:00 (Brasília)',
      });
    });
  });

  describe('Telegram', () => {
    it('gera texto HTML com chat_id e o título em negrito', () => {
      expect(toTelegramPayload(down, '12345')).toEqual({
        chat_id: '12345',
        parse_mode: 'HTML',
        text: '<b>🔴 Serviço fora do ar</b>\nNF-e fora do ar em SP\n09/07, 21:00 (Brasília)',
      });
    });

    it('título com marcação chega inteiro, com &, < e > escapados', () => {
      const title = 'NT2023.002_v1.02 *nova* [errata] `x` <b>A & B</b>';
      const { text } = toTelegramPayload(
        { type: 'TECHNICAL_NOTE', occurredAt: AT, payload: { title } },
        '1'
      );
      expect(text).toBe(
        '<b>📄 Nova Nota Técnica</b>\n' +
          'NT2023.002_v1.02 *nova* [errata] `x` &lt;b&gt;A &amp; B&lt;/b&gt;\n' +
          '09/07, 21:00 (Brasília)'
      );
    });
  });

  it('serviço lento sai como instável, em amarelo e sem prioridade alta', () => {
    const slow: NotificationEventDTO = { ...down, currentState: 'SLOWDOWN' };
    const title = '🟡 Serviço instável';
    expect(toDiscordPayload(slow).embeds[0]!.title).toBe(title);
    expect(toDiscordPayload(slow).embeds[0]!.color).not.toBe(
      toDiscordPayload(down).embeds[0]!.color
    );
    expect(toSlackPayload(slow).attachments[0]!.title).toBe(title);
    expect(toTelegramPayload(slow, '1').text).toContain(title);
    expect(toGoogleChatPayload(slow).text).toContain(title);
    expect(toTeamsPayload(slow).attachments[0]!.content.body[0]).toMatchObject({
      text: title,
      color: 'Warning',
    });
    expect(toNtfyPayload(slow, 't')).toMatchObject({ title, priority: 3 });
  });

  it('cores diferem por tipo de evento (DOWN vermelho ≠ RECOVERED verde)', () => {
    const recovered: NotificationEventDTO = { ...down, type: 'SERVICE_RECOVERED' };
    expect(toDiscordPayload(down).embeds[0]!.color).not.toBe(
      toDiscordPayload(recovered).embeds[0]!.color
    );
  });

  it('DAILY_DIGEST mostra os NÚMEROS do resumo (não só o título)', () => {
    const digest: NotificationEventDTO = {
      type: 'DAILY_DIGEST',
      occurredAt: AT,
      payload: {
        total: 135,
        operational: 130,
        availability: 96.3,
        degradedSources: ['availability'],
      },
    };
    const desc = toDiscordPayload(digest).embeds[0]!.description;
    expect(desc).toContain('96,3%');
    expect(desc).toContain('130/135');
    expect(desc).toContain('availability'); // fonte degradada listada
    expect(desc).not.toContain('\n'); // sem problema, uma linha só
  });

  describe('DAILY_DIGEST com serviços com problema', () => {
    const digestWith = (services: readonly DigestService[]): NotificationEventDTO =>
      buildDigestEvent(
        {
          environment: 'production',
          generatedAt: AT,
          total: 135,
          operational: 130,
          failing: 5,
          availability: 96.3,
          avgLatencyMs: 200,
          byDocument: [],
          byAuthorizer: [],
        },
        0,
        new Date(AT),
        null,
        services
      )!;
    const service = (
      document: DigestService['document'],
      uf: DigestService['uf'],
      authorizer: DigestService['authorizer'],
      state: DigestService['state']
    ): DigestService => ({ document, uf, authorizer, state });

    it('diz quais estão fora do ar e instáveis, por autorizador', () => {
      const digest = digestWith([
        service(DocumentType.CTe, 'SP', 'SP', 'SLOWDOWN'),
        service(DocumentType.NFe, 'MT', 'MT', 'DOWN'),
        service(DocumentType.NFe, 'AC', 'SVRS', 'DOWN'),
        service(DocumentType.NFe, 'AL', 'SVRS', 'DOWN'),
        service(DocumentType.NFe, 'BA', 'BA', 'OPERATIONAL'),
        service(DocumentType.NFe, 'PR', 'PR', 'CONTINGENCY'),
        service(DocumentType.NFe, 'PE', 'PE', 'ERROR'),
      ]);
      expect(describeEvent(digest).split('\n')).toEqual([
        'Disponibilidade 96,3% · 130/135 no ar',
        'SVRS: NF-e fora do ar em AC, AL',
        'NF-e fora do ar em MT',
        'CT-e instável em SP',
      ]);
      expect(toTeamsPayload(digest).attachments[0]!.content.body).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ text: expect.stringContaining('NF-e fora do ar em MT') }),
        ])
      );
    });

    it('com muitos, mostra os primeiros e conta o resto', () => {
      const ufs = ['AM', 'BA', 'GO', 'MG', 'MS', 'MT', 'PE', 'PR', 'RS', 'SP'] as const;
      const lines = describeEvent(
        digestWith(ufs.map((uf) => service(DocumentType.NFe, uf, uf, 'DOWN')))
      ).split('\n');
      expect(lines).toHaveLength(10);
      expect(lines[8]).toBe('NF-e fora do ar em PR');
      expect(lines[9]).toBe('e mais 2 serviços');
    });
  });

  it('COLLECTION_STALE diz há quantos minutos não chega coleta nova', () => {
    const stale: NotificationEventDTO = {
      type: 'COLLECTION_STALE',
      occurredAt: AT,
      payload: { lastCollectionAt: '2026-07-09T23:28:00.000Z', minutesSince: 32 },
    };
    const embed = toDiscordPayload(stale).embeds[0]!;
    expect(embed.title).toContain('Coleta parada');
    expect(embed.description).toContain('há 32 min');
  });

  it('COLLECTION_STALE sem os minutos ainda descreve o problema', () => {
    const stale: NotificationEventDTO = { type: 'COLLECTION_STALE', occurredAt: AT };
    expect(toDiscordPayload(stale).embeds[0]!.description).toContain('há tempo demais');
  });

  it('COLLECTION_RECOVERED diz quanto tempo a coleta ficou parada, em verde', () => {
    const back: NotificationEventDTO = {
      type: 'COLLECTION_RECOVERED',
      occurredAt: AT,
      payload: { minutes: 130 },
    };
    expect(toDiscordPayload(back).embeds[0]).toMatchObject({
      title: '🟢 Coleta normalizada',
      description: 'A coleta voltou, depois de 2 h 10 min parada: o painel e a API estão em dia',
      color: 0x2e_ca_8b,
    });
    expect(toTeamsPayload(back).attachments[0]!.content.body[0]!.color).toBe('Good');
    expect(describeEvent({ ...back, payload: {} })).toBe(
      'A coleta voltou: o painel e a API estão em dia'
    );
  });

  it('BRAZIL_PROBE_STALE diz desde quando e o último erro', () => {
    const stale: NotificationEventDTO = {
      type: 'BRAZIL_PROBE_STALE',
      occurredAt: AT,
      payload: { lastMeasuredAt: AT, minutesSince: 45, reason: 'HTTP 500' },
    };
    const embed = toDiscordPayload(stale).embeds[0]!;
    expect(embed.title).toContain('São Paulo');
    expect(embed.description).toContain('há 45 min');
    expect(embed.description).toContain('HTTP 500');
  });

  it('BRAZIL_PROBE_RECOVERED diz quanto tempo a medida faltou, em verde', () => {
    const back: NotificationEventDTO = {
      type: 'BRAZIL_PROBE_RECOVERED',
      occurredAt: AT,
      payload: { lastMeasuredAt: AT, minutes: 70 },
    };
    expect(toDiscordPayload(back).embeds[0]).toMatchObject({
      title: '🟢 Medida de São Paulo normalizada',
      description:
        'A medida do tempo de resposta feita de São Paulo voltou, depois de 1 h 10 min sem chegar',
      color: 0x2e_ca_8b,
    });
    expect(toTeamsPayload(back).attachments[0]!.content.body[0]!.color).toBe('Good');
  });

  it('NFSE_DOWN diz qual API, desde quando (Brasília) e o motivo', () => {
    const nfse: NotificationEventDTO = {
      type: 'NFSE_DOWN',
      serviceId: 'NFSe:sefin',
      occurredAt: AT,
      payload: {
        api: 'sefin',
        name: 'Sefin Nacional',
        since: '2026-12-15T17:00:00.000Z',
        detail: 'ECONNREFUSED',
      },
    };
    const embed = toDiscordPayload(nfse).embeds[0]!;
    expect(embed.title).toContain('NFS-e Nacional fora do ar');
    expect(embed.description).toBe(
      'Sefin Nacional fora do ar desde as 14:00 (horário de Brasília): ECONNREFUSED'
    );
    expect(toTeamsPayload(nfse).attachments[0]!.content.body[0]!.color).toBe('Attention');
  });

  it('NFSE_RECOVERED diz quanto tempo durou', () => {
    const nfse: NotificationEventDTO = {
      type: 'NFSE_RECOVERED',
      serviceId: 'NFSe:adn',
      occurredAt: AT,
      payload: { api: 'adn', name: 'ADN', minutes: 15 },
    };
    expect(toDiscordPayload(nfse).embeds[0]!.description).toBe(
      'ADN voltou a responder, depois de 15 min fora'
    );
    expect(toTeamsPayload(nfse).attachments[0]!.content.body[0]!.color).toBe('Good');
  });

  it.each([
    [0, '0 min'],
    [40, '40 min'],
    [59, '59 min'],
    [60, '1 h'],
    [61, '1 h 1 min'],
    [1575, '26 h 15 min'],
    [2879, '47 h 59 min'],
    [2880, '2 dias'],
    [4320, '3 dias'],
    [4350, '3 dias e 30 min'],
    [4515, '3 dias e 3 h 15 min'],
  ])('%i min de parada saem como "%s" nos três avisos', (minutes, text) => {
    const describe = (type: NotificationEventDTO['type'], payload: Record<string, unknown>) =>
      describeEvent({ type, occurredAt: AT, payload });
    expect(describe('COLLECTION_STALE', { minutesSince: minutes })).toBe(
      `Nenhuma coleta nova há ${text}: o painel e a API mostram dados antigos`
    );
    expect(describe('BRAZIL_PROBE_STALE', { minutesSince: minutes })).toBe(
      `A medida do tempo de resposta feita de São Paulo não chega há ${text}`
    );
    expect(describe('NFSE_RECOVERED', { name: 'ADN', minutes })).toBe(
      `ADN voltou a responder, depois de ${text} fora`
    );
  });

  it('Slack tolera occurredAt inválido (ts vira 0, não NaN)', () => {
    const bad: NotificationEventDTO = { ...down, occurredAt: 'não-é-data' };
    const p = toSlackPayload(bad);
    expect(p.attachments[0]!.ts).toBe(0);
    expect(Number.isNaN(p.attachments[0]!.ts)).toBe(false);
  });
});

describe('describeEvent com serviço', () => {
  it('traz o autorizador quando ele atende outra UF, como nas mensagens agrupadas', () => {
    const at = (uf: string, authorizer: string) =>
      describeEvent({ ...down, serviceId: `CTe:${uf}`, uf, payload: { authorizer } });
    expect(at('AC', 'SVRS')).toBe('SVRS: CT-e fora do ar em AC');
    expect(at('MT', 'MT')).toBe('CT-e fora do ar em MT');
  });

  it('sair da contingência fora do ar ou lento não vira notícia boa em nenhum canal', () => {
    const exited: NotificationEventDTO = {
      ...down,
      type: 'CONTINGENCY_EXITED',
      previousState: 'CONTINGENCY',
    };
    const title = '🟠 Saiu da contingência sem voltar ao normal';
    const text = 'NF-e saiu da contingência e está fora do ar em SP';
    expect(toDiscordPayload(exited).embeds[0]).toMatchObject({
      title,
      description: text,
      color: 0xf1_74_25,
    });
    expect(toSlackPayload(exited).attachments[0]).toMatchObject({ title, text, color: '#f17425' });
    expect(toTelegramPayload(exited, '1').text).toBe(`<b>${title}</b>\n${text}\n${WHEN}`);
    expect(toGoogleChatPayload(exited).text).toBe(`*${title}*\n${text}\n${WHEN}`);
    expect(toNtfyPayload(exited, 't')).toMatchObject({ title, message: `${text}\n${WHEN}` });
    expect(toTeamsPayload(exited).attachments[0]!.content.body[0]).toMatchObject({
      text: title,
      color: 'Warning',
    });
    expect(describeEvent({ ...exited, currentState: 'SLOWDOWN' })).toBe(
      'NF-e saiu da contingência e está instável em SP'
    );
    const fine = toDiscordPayload({ ...exited, currentState: 'OPERATIONAL' }).embeds[0]!;
    expect(fine).toMatchObject({
      title: '🟢 Saiu da contingência',
      description: 'NF-e saiu da contingência em SP',
    });
  });
});

describe('hora da ocorrência no Telegram, no Google Chat e no ntfy', () => {
  const messages = (event: NotificationEventDTO) => ({
    telegram: toTelegramPayload(event, '1').text,
    googleChat: toGoogleChatPayload(event).text,
    ntfy: toNtfyPayload(event, 't').message,
  });

  it('continua no fim de uma mensagem cortada, dentro do limite do canal', () => {
    // O título mais comprido, com um texto que passa do limite em caracteres e em bytes.
    const long: NotificationEventDTO = {
      ...down,
      type: 'CONTINGENCY_EXITED',
      payload: { authorizer: 'é&'.repeat(5000) },
    };
    const { telegram, googleChat, ntfy } = messages(long);
    for (const text of [telegram, googleChat, ntfy]) {
      expect(text.endsWith(`…\n${WHEN}`)).toBe(true);
    }
    // O Telegram conta caracteres; o Google Chat e o ntfy, bytes.
    expect(telegram.length).toBeLessThanOrEqual(4096);
    expect(utf8Bytes(googleChat)).toBeLessThanOrEqual(4096);
    expect(utf8Bytes(ntfy)).toBeLessThanOrEqual(4096);
  });

  it('sem data válida, a mensagem sai sem a linha da hora', () => {
    for (const text of Object.values(messages({ ...down, occurredAt: 'ontem' }))) {
      expect(text.endsWith('NF-e fora do ar em SP')).toBe(true);
    }
  });
});

describe('voltar pela contingência', () => {
  it('não diz "voltou ao normal" em nenhum canal', () => {
    const back: NotificationEventDTO = {
      ...down,
      type: 'SERVICE_RECOVERED',
      previousState: 'DOWN',
      currentState: 'CONTINGENCY',
    };
    const title = '🟠 Voltou a autorizar, pela contingência';
    const text = 'NF-e voltou a autorizar pela contingência em SP';
    expect(toDiscordPayload(back).embeds[0]).toMatchObject({
      title,
      description: text,
      color: 0xf1_74_25,
    });
    expect(toSlackPayload(back).attachments[0]).toMatchObject({ title, text, color: '#f17425' });
    expect(toTelegramPayload(back, '1').text).toBe(`<b>${title}</b>\n${text}\n${WHEN}`);
    expect(toGoogleChatPayload(back).text).toBe(`*${title}*\n${text}\n${WHEN}`);
    expect(toNtfyPayload(back, 't')).toMatchObject({ title, message: `${text}\n${WHEN}` });
    expect(toTeamsPayload(back).attachments[0]!.content.body[0]).toMatchObject({
      text: title,
      color: 'Warning',
    });
    expect(describeEvent({ ...back, currentState: 'OPERATIONAL' })).toBe(
      'NF-e voltou ao normal em SP'
    );
  });
});

describe('describeEvent com publicação oficial', () => {
  it('traz o tipo, os documentos e o título', () => {
    const text = describeEvent({
      type: 'OFFICIAL_PUBLICATION',
      occurredAt: AT,
      payload: {
        category: 'legislation',
        title: 'Ajuste SINIEF 12/2026',
        documents: ['NFe', 'NFCe'],
      },
    });
    expect(text).toBe('[Ajuste SINIEF · NF-e, NFC-e] Ajuste SINIEF 12/2026');
  });

  it('sem documentos, fica só o tipo; sem categoria conhecida, só o título', () => {
    const informe = describeEvent({
      type: 'OFFICIAL_PUBLICATION',
      occurredAt: AT,
      payload: { category: 'technical-report', title: 'Informe Técnico 2026.002' },
    });
    expect(informe).toBe('[Informe Técnico] Informe Técnico 2026.002');
    const plain = describeEvent({
      type: 'OFFICIAL_PUBLICATION',
      occurredAt: AT,
      payload: { title: 'Algo' },
    });
    expect(plain).toBe('Algo');
  });
});

describe('paradas anunciadas pelo SVRS', () => {
  const outage = (
    type: 'MAINTENANCE_ANNOUNCED' | 'MAINTENANCE_CHANGED',
    payload: Record<string, unknown>
  ): NotificationEventDTO => ({
    type,
    occurredAt: AT,
    payload: {
      title: 'Manutenção Data Center SVRS',
      link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3100',
      documents: ['NFe', 'NFCe'],
      date: '2027-01-03',
      start: '2027-01-03T10:00:00.000Z',
      end: '2027-01-03T12:00:00.000Z',
      ...payload,
    },
  });

  it('a parada nova traz os documentos, o dia, o horário e o título', () => {
    expect(describeEvent(outage('MAINTENANCE_ANNOUNCED', {}))).toBe(
      '[NF-e, NFC-e] Domingo, 03/01/2027, das 07:00 às 09:00 (horário de Brasília): ' +
        'Manutenção Data Center SVRS'
    );
  });

  it('diz o dia do fim quando a parada vira a meia-noite, e o que falta no aviso', () => {
    const overnight = outage('MAINTENANCE_ANNOUNCED', {
      start: '2027-01-03T01:00:00.000Z',
      end: '2027-01-03T05:00:00.000Z',
      date: '2027-01-02',
    });
    expect(describeEvent(overnight)).toContain(
      'Sábado, 02/01/2027, das 22:00 às 02:00 do dia 03/01'
    );
    expect(describeEvent(outage('MAINTENANCE_ANNOUNCED', { end: null }))).toContain(
      'Domingo, 03/01/2027, a partir das 07:00 (horário de Brasília):'
    );
    expect(describeEvent(outage('MAINTENANCE_ANNOUNCED', { start: null, end: null }))).toBe(
      '[NF-e, NFC-e] Domingo, 03/01/2027, sem horário no aviso: Manutenção Data Center SVRS'
    );
  });

  it('a mudança de horário traz o novo e o antigo; o cancelamento, o que tinha', () => {
    const moved = outage('MAINTENANCE_CHANGED', {
      change: 'rescheduled',
      date: '2027-01-10',
      start: '2027-01-10T10:00:00.000Z',
      end: '2027-01-10T12:00:00.000Z',
      previous: {
        date: '2027-01-03',
        start: '2027-01-03T10:00:00.000Z',
        end: '2027-01-03T12:00:00.000Z',
      },
    });
    expect(describeEvent(moved)).toBe(
      '[NF-e, NFC-e] Passou para domingo, 10/01/2027, das 07:00 às 09:00 (horário de Brasília); ' +
        'era domingo, 03/01/2027, das 07:00 às 09:00: Manutenção Data Center SVRS'
    );
    expect(toDiscordPayload(moved).embeds[0]!.title).toBe('🔁 Parada do SVRS mudou de horário');

    const cancelled = outage('MAINTENANCE_CHANGED', { change: 'cancelled' });
    expect(describeEvent(cancelled)).toBe(
      '[NF-e, NFC-e] A parada de domingo, 03/01/2027, das 07:00 às 09:00 (horário de Brasília) ' +
        'saiu da agenda do portal: Manutenção Data Center SVRS'
    );
    expect(toDiscordPayload(cancelled).embeds[0]!.title).toBe('❌ Parada do SVRS cancelada');
    expect(toTeamsPayload(cancelled).attachments[0]!.content.body[0]).toMatchObject({
      color: 'Accent',
    });
  });

  it('leva o link do aviso em todos os canais', () => {
    const event = outage('MAINTENANCE_ANNOUNCED', {});
    expect(toDiscordPayload(event).embeds[0]!.title).toBe('🛠️ Parada anunciada pelo SVRS');
    expect(toDiscordPayload(event).embeds[0]!.description).toContain(
      '[Abrir a publicação](https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3100)'
    );
    expect(toNtfyPayload(event, 't').click).toBe(
      'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3100'
    );
  });

  it('o resumo de várias, sem data, fica com o título', () => {
    const burst = outage('MAINTENANCE_ANNOUNCED', {
      title: '9 paradas novas de uma vez: A; B; C e mais 6',
      link: null,
      date: undefined,
      documents: ['CTe'],
    });
    expect(describeEvent(burst)).toBe('[CT-e] 9 paradas novas de uma vez: A; B; C e mais 6');
  });
});

describe('describeEvent com Nota Técnica', () => {
  const nt = (payload: Record<string, unknown>): NotificationEventDTO => ({
    type: 'TECHNICAL_NOTE',
    occurredAt: AT,
    payload,
  });

  it('prefixa a sigla do documento', () => {
    expect(describeEvent(nt({ title: 'Nota Técnica 2026.004', document: 'NF3e' }))).toBe(
      '[NF3e] Nota Técnica 2026.004'
    );
    expect(describeEvent(nt({ title: 'Nota Técnica BP-e 2026.006', document: 'BPe' }))).toBe(
      '[BP-e] Nota Técnica BP-e 2026.006'
    );
  });

  it('sem documento no payload mantém só o título', () => {
    expect(describeEvent(nt({ title: 'Nota Técnica 2026.001' }))).toBe('Nota Técnica 2026.001');
  });
});

describe('describeEvent com lembrete de Nota Técnica', () => {
  const reminder = (payload: Record<string, unknown>): NotificationEventDTO => ({
    type: 'TECHNICAL_NOTE_REMINDER',
    occurredAt: AT,
    payload: {
      name: 'NF-e e NFC-e, NT 2026.011',
      version: '1.10',
      kind: 'production',
      date: '2027-01-11',
      until: false,
      daysBefore: 7,
      link: 'https://www.nfe.fazenda.gov.br/nt.pdf',
      notice: null,
      ...payload,
    },
  });

  it('diz o nome, o ambiente, a data e quanto falta', () => {
    expect(describeEvent(reminder({}))).toBe(
      'NF-e e NFC-e, NT 2026.011 v1.10 entra em produção em 11/01/2027 (daqui a 7 dias)'
    );
    expect(describeEvent(reminder({ kind: 'homologation', daysBefore: 1, until: true }))).toBe(
      'NF-e e NFC-e, NT 2026.011 v1.10 entra em homologação até 11/01/2027 (amanhã)'
    );
  });

  it('avisa quando um aviso do portal mexe nas datas da NT', () => {
    const notice = {
      title: 'AVISO: Alteração em datas de implantação',
      link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022',
      publishedAt: '2026-12-20',
    };
    expect(describeEvent(reminder({ notice })).split('\n')[1]).toBe(
      'Atenção: um aviso do portal de 20/12/2026 mexe nas datas desta NT: ' +
        'AVISO: Alteração em datas de implantação'
    );
  });

  it('sai com título próprio e o link da NT', () => {
    const { embeds } = toDiscordPayload(reminder({}));
    expect(embeds[0]!.title).toBe('⏰ Lembrete de Nota Técnica');
    expect(embeds[0]!.description).toContain('https://www.nfe.fazenda.gov.br/nt.pdf');
    expect(toNtfyPayload(reminder({}), 't').click).toBe('https://www.nfe.fazenda.gov.br/nt.pdf');
  });
});
