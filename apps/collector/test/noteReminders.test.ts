import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DocumentType,
  type NewsItemDTO,
  type NotificationEventDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import {
  Notifier,
  parseNotifierConfig,
  type Channel,
  type NotifyResult,
} from '@monitor-sefaz/notifier';
import {
  daysUntil,
  planNoteReminders,
  sendNoteReminders,
  type NoteReminders,
} from '../src/noteReminders.js';
import { loadNotifierState } from '../src/notifierState.js';

const row = (
  version: string,
  homologation: string | null,
  production: string | null,
  scope: string | null = null
): RolloutRowDTO => ({ version, scope, homologation, production });

const note = (title: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: `https://www.nfe.fazenda.gov.br/${encodeURIComponent(title)}.pdf`,
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: '2026-12-01',
  firstSeenAt: '2026-12-01T12:00:00.000Z',
  ...over,
});

/** Meio-dia em Brasília do dia `AAAA-MM-DD`, em ISO (UTC). */
const noon = (day: string) => `${day}T15:00:00.000Z`;

const plan = (items: readonly NewsItemDTO[], at: string, sent: NoteReminders = {}) =>
  planNoteReminders(items, at, sent);
const keys = (items: readonly NewsItemDTO[], at: string, sent: NoteReminders = {}) =>
  plan(items, at, sent).map((r) => r.key);

const NT = note('Nota Técnica 2026.011 v1.00', {
  rollout: [row('1.00', '11/01/2027', '18/01/2027')],
});

describe('daysUntil', () => {
  it('conta dias de calendário, sem depender da hora', () => {
    expect(daysUntil('2027-01-04', '2027-01-11')).toBe(7);
    expect(daysUntil('2027-01-10', '2027-01-11')).toBe(1);
    expect(daysUntil('2027-01-11', '2027-01-11')).toBe(0);
  });
});

describe('planNoteReminders', () => {
  it('lembra 7 e 1 dia antes da homologação e da produção', () => {
    expect(keys([NT], noon('2027-01-04'))).toEqual(['NFe|2026.011|homologation|2027-01-11|7']);
    expect(keys([NT], noon('2027-01-10'))).toEqual(['NFe|2026.011|homologation|2027-01-11|1']);
    expect(keys([NT], noon('2027-01-11'))).toEqual(['NFe|2026.011|production|2027-01-18|7']);
    expect(keys([NT], noon('2027-01-17'))).toEqual(['NFe|2026.011|production|2027-01-18|1']);
    for (const day of ['2027-01-03', '2027-01-05', '2027-01-09', '2027-01-12', '2027-01-18']) {
      expect(keys([NT], noon(day)), day).toEqual([]);
    }
  });

  it('conta o dia em Brasília, não em UTC', () => {
    // 02:30 UTC de 04/01 ainda é 23:30 de 03/01 em Brasília: faltam 8 dias.
    expect(keys([NT], '2027-01-04T02:30:00.000Z')).toEqual([]);
    expect(keys([NT], '2027-01-04T03:00:00.000Z')).toHaveLength(1);
    // 23:59 de 04/01 em Brasília já é 05/01 em UTC, e ainda é o dia do lembrete.
    expect(keys([NT], '2027-01-05T02:59:00.000Z')).toHaveLength(1);
  });

  it('não repete o lembrete já dado, nem nas coletas seguintes do mesmo dia', () => {
    const sent = { 'NFe|2026.011|homologation|2027-01-11|7': '2027-01-11' };
    for (const minute of [0, 5, 10, 600]) {
      const at = new Date(Date.parse(noon('2027-01-04')) + minute * 60_000).toISOString();
      expect(keys([NT], at, sent)).toEqual([]);
    }
  });

  it('separa os documentos: o mesmo número em duas NTs dá dois lembretes', () => {
    const cte = note('Nota Técnica 2026.011 v1.00 CT-e', {
      documents: [DocumentType.CTe],
      rollout: [row('1.00', '11/01/2027', null)],
    });
    expect(keys([NT, cte], noon('2027-01-04'))).toEqual([
      'NFe|2026.011|homologation|2027-01-11|7',
      'CTe|2026.011|homologation|2027-01-11|7',
    ]);
  });

  it('não lembra célula com duas datas nem só com o mês', () => {
    const items = [
      note('Nota Técnica 2026.012 v1.00', {
        rollout: [row('1.00', '11/01/2027 e 18/01/2027', '01/2027')],
      }),
    ];
    for (const day of ['2027-01-04', '2027-01-10', '2027-01-11', '2027-01-17', '2026-12-25']) {
      expect(keys(items, noon(day)), day).toEqual([]);
    }
  });

  it('data trocada por versão nova não gera lembrete da antiga', () => {
    const items = [
      note('Nota Técnica 2026.013 v1.01', {
        publishedAt: '2026-12-15',
        rollout: [row('1.01', null, '25/01/2027')],
      }),
      note('Nota Técnica 2026.013 v1.00', { rollout: [row('1.00', null, '18/01/2027')] }),
    ];
    expect(keys(items, noon('2027-01-11'))).toEqual([]);
    expect(keys(items, noon('2027-01-18'))).toEqual(['NFe|2026.013|production|2027-01-25|7']);
  });

  it('na tabela da versão atual, só a data da linha dela conta', () => {
    const items = [
      note('Nota Técnica 2026.014 v1.10', {
        rollout: [row('1.00', null, '18/01/2027'), row('1.10', null, '25/01/2027')],
      }),
    ];
    expect(keys(items, noon('2027-01-11'))).toEqual([]);
    expect(keys(items, noon('2027-01-18'))).toHaveLength(1);
  });

  it('sem versão no título, só a linha da versão mais nova da tabela conta', () => {
    const items = [
      note('Nota Técnica 2026.015', {
        rollout: [
          row('1.00', null, '18/01/2027'),
          row('1.01', null, 'Implementação futura'),
          row('1.10', null, '01/02/2027'),
        ],
      }),
    ];
    expect(keys(items, noon('2027-01-11'))).toEqual([]);
    expect(keys(items, noon('2027-01-25'))).toEqual(['NFe|2026.015|production|2027-02-01|7']);
    const single = [note('Nota Técnica 2026.016', { rollout: [row('1.00', null, '18/01/2027')] })];
    expect(keys(single, noon('2027-01-11'))).toEqual(['NFe|2026.016|production|2027-01-18|7']);
  });

  it('o lembrete traz o nome, a data, o ambiente e o link', () => {
    const [reminder] = plan([NT], noon('2027-01-17'));
    expect(reminder!.event).toEqual({
      type: 'TECHNICAL_NOTE_REMINDER',
      occurredAt: noon('2027-01-17'),
      payload: {
        name: 'NF-e e NFC-e, NT 2026.011',
        title: 'Nota Técnica 2026.011 v1.00',
        version: '1.00',
        kind: 'production',
        date: '2027-01-18',
        until: false,
        daysBefore: 1,
        link: NT.link,
        documents: [DocumentType.NFe],
        notice: null,
      },
    });
  });

  it('diz quando um aviso do portal mexe nas datas da NT', () => {
    const notice = note('AVISO: Alteração em datas de implantação de Notas Técnicas', {
      category: 'news',
      link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022',
      publishedAt: '2026-12-20',
      dateNotice: [{ document: DocumentType.NFe, number: '2026.011' }],
    });
    const [reminder] = plan([NT, notice], noon('2027-01-04'));
    expect(reminder!.event.payload?.notice).toEqual({
      title: notice.title,
      link: notice.link,
      publishedAt: '2026-12-20',
    });
  });
});

describe('sendNoteReminders', () => {
  const [reminder] = plan([NT], noon('2027-01-04'));
  const result = (r: Partial<NotifyResult>) => async () => ({ sent: 0, failed: 0, ...r });

  it('marca o que algum canal recebeu e guarda os canais que falharam', async () => {
    const undelivered = [{ event: reminder!.event, channels: ['b'] }];
    const next = await sendNoteReminders(
      result({ sent: 1, failed: 1, undelivered }),
      [reminder!],
      {},
      '2027-01-04'
    );
    expect(next.sent).toEqual({ [reminder!.key]: '2027-01-11' });
    expect(next.pending).toEqual(undelivered);
  });

  it('não marca o que nenhum canal recebeu: a próxima coleta tenta de novo', async () => {
    const undelivered = [{ event: reminder!.event, channels: ['a'] }];
    const next = await sendNoteReminders(
      result({ failed: 1, undelivered }),
      [reminder!],
      {},
      '2027-01-04'
    );
    expect(next).toEqual({ sent: {}, pending: [] });
  });

  it('o lembrete que o NOTIFY_EVENTS deixa de fora conta como dado', async () => {
    const notifier = new Notifier(
      parseNotifierConfig({
        NOTIFY_WEBHOOK_URL: 'https://exemplo.com.br/hook',
        NOTIFY_EVENTS: 'SERVICE_DOWN',
      })
    );
    const next = await sendNoteReminders(
      (events) => notifier.notify(events),
      [reminder!],
      {},
      '2027-01-04'
    );
    expect(next.sent).toEqual({ [reminder!.key]: '2027-01-11' });
  });

  it('com coletas a cada 5 minutos, cada lembrete sai uma vez', async () => {
    const out: string[] = [];
    let sent: NoteReminders = {};
    const start = Date.parse('2027-01-01T03:00:00.000Z');
    for (let at = start; at < Date.parse('2027-01-20T03:00:00.000Z'); at += 5 * 60_000) {
      const now = new Date(at).toISOString();
      const next = await sendNoteReminders(
        async (events) => {
          out.push(...events.map((e) => `${now.slice(0, 10)} ${String(e.payload?.daysBefore)}`));
          return { sent: events.length, failed: 0 };
        },
        planNoteReminders([NT], now, sent),
        sent,
        new Date(at - 3 * 3_600_000).toISOString().slice(0, 10)
      );
      sent = next.sent;
    }
    expect(out).toEqual(['2027-01-04 7', '2027-01-10 1', '2027-01-11 7', '2027-01-17 1']);
  });

  it('esquece as datas que já passaram', async () => {
    const sent = { velha: '2027-01-03', hoje: '2027-01-04', adiante: '2027-01-11' };
    const next = await sendNoteReminders(result({}), [], sent, '2027-01-04');
    expect(next.sent).toEqual({ hoje: '2027-01-04', adiante: '2027-01-11' });
  });

  it('entrega pelo Notifier só aos canais que aceitam o tipo', async () => {
    const delivered: NotificationEventDTO[] = [];
    const channel: Channel = { name: 'a', send: async (event) => void delivered.push(event) };
    const only = (types: string[]) =>
      new Notifier({
        channels: [channel],
        eventFilter: new Set(types as NotificationEventDTO['type'][]),
        ufFilter: null,
      });
    await sendNoteReminders(
      (e) => only(['TECHNICAL_NOTE']).notify(e),
      [reminder!],
      {},
      '2027-01-04'
    );
    expect(delivered).toEqual([]);
    await sendNoteReminders(
      (e) => only(['TECHNICAL_NOTE_REMINDER']).notify(e),
      [reminder!],
      {},
      '2027-01-04'
    );
    expect(delivered).toEqual([reminder!.event]);
  });
});

describe('noteReminders no notifier-state.json', () => {
  it('passa de uma coleta para a outra', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'reminders-')), 'notifier-state.json');
    writeFileSync(
      path,
      JSON.stringify({
        lastDigestDate: null,
        noteReminders: { 'NFe|2026.011|production|2027-01-18|7': '2027-01-18', ruim: 3 },
      })
    );
    expect(loadNotifierState(path).noteReminders).toEqual({
      'NFe|2026.011|production|2027-01-18|7': '2027-01-18',
    });
  });
});
