import { describe, expect, it } from 'vitest';
import {
  DocumentType,
  emptyIncidentArchive,
  type NewsItemDTO,
  type RolloutRowDTO,
} from '@monitor-sefaz/contracts';
import {
  agendaDateLabel,
  buildAgenda,
  daysUntilLabel,
  type AgendaEntry,
  type AgendaNote,
} from '../src/lib/agenda.js';
import { renderAgendaCalendar } from '../src/lib/agendaCalendar.js';
import { TOPIC_FEEDS } from '../src/lib/feedPaths.js';
import { renderTopicFeeds } from '../src/lib/topicFeeds.js';

const TODAY = '2026-12-18';
const SITE = 'https://exemplo.com.br/';

const row = (
  version: string,
  homologation: string | null,
  production: string | null,
  scope: string | null = null
): RolloutRowDTO => ({ version, scope, homologation, production });

const note = (title: string, over: Partial<NewsItemDTO> = {}): NewsItemDTO => ({
  id: title,
  title,
  link: 'https://www.nfe.fazenda.gov.br/nt.pdf',
  source: 'Portal da NF-e',
  category: 'technical-note',
  documents: [DocumentType.NFe],
  publishedAt: '2026-12-01',
  firstSeenAt: '2026-12-01T12:00:00.000Z',
  ...over,
});

const notice = (over: Partial<NewsItemDTO> = {}): NewsItemDTO =>
  note('AVISO: Alteração em datas de implantação de Notas Técnicas', {
    category: 'news',
    link: 'https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022',
    publishedAt: '2026-12-10',
    dateNotice: [{ document: DocumentType.NFe, number: '2026.007' }],
    ...over,
  });

const show = (entries: readonly AgendaEntry[]) =>
  entries.map((e) => `${e.note.name} ${agendaDateLabel(e)}`);
const names = (notes: readonly AgendaNote[]) => notes.map((n) => n.name);

describe('buildAgenda', () => {
  const items = [
    note('Nota Técnica 2026.011 v1.00', {
      rollout: [row('1.00', '11/01/2027', '18/01/2027', 'Eventos novos')],
      rolloutReadAt: '2026-12-02T10:00:00.000Z',
    }),
    note('Nota Técnica 2026.008 v1.02', {
      rollout: [
        row('1.00', '01/02/2027', '01/03/2027', 'NB01-30'),
        row('1.02', null, 'Até 20/12/2026'),
      ],
    }),
    note('Nota Técnica 2026.008 v1.01', { rollout: [row('1.01', null, '16/01/2027')] }),
    note('Nota Técnica CT-e 2026.004 v1.02', {
      documents: [DocumentType.CTe],
      rollout: [row('1.02', 'Implantada', '14/12/2026')],
    }),
    note('Nota Técnica 2026.006 v1.00', {
      documents: [DocumentType.BPe],
      rollout: [row('1.00', '02/2027', '03/2027')],
    }),
  ];

  it('lista só as datas que ainda não passaram, em ordem, com cada ambiente à parte', () => {
    const agenda = buildAgenda(items, TODAY);
    expect(show(agenda.production)).toEqual([
      'NF-e e NFC-e, NT 2026.008 até 20/12/2026',
      'NF-e e NFC-e, NT 2026.011 18/01/2027',
      'BP-e, NT 2026.006 março de 2027',
      'NF-e e NFC-e, NT 2026.008 01/03/2027',
    ]);
    expect(show(agenda.homologation)).toEqual([
      'NF-e e NFC-e, NT 2026.011 11/01/2027',
      'BP-e, NT 2026.006 fevereiro de 2027',
      'NF-e e NFC-e, NT 2026.008 01/02/2027',
    ]);
    expect(agenda.readAt).toBe('2026-12-02T10:00:00.000Z');
  });

  it('diz quando a data é de uma linha de versão anterior', () => {
    const { production } = buildAgenda(items, TODAY);
    expect(production.map((e) => e.older)).toEqual([false, false, false, true]);
    expect(production[3]!.parts).toEqual([{ version: '1.00', scope: 'NB01-30' }]);
  });

  it('a data de hoje ainda aparece, e a de ontem não', () => {
    const at = (day: string) =>
      buildAgenda([note('Nota Técnica 2026.001', { rollout: [row('1.00', null, day)] })], TODAY)
        .production.length;
    expect(at('18/12/2026')).toBe(1);
    expect(at('17/12/2026')).toBe(0);
  });

  it('filtra por documento', () => {
    expect(show(buildAgenda(items, TODAY, DocumentType.BPe).production)).toEqual([
      'BP-e, NT 2026.006 março de 2027',
    ]);
  });

  it('não adivinha: o que não deu para ler vai para "sem data lida", com o porquê', () => {
    const { production, unread, undated } = buildAgenda(
      [
        note('Nota Técnica 2026.021'),
        note('Nota Técnica 2026.022', { noteAttempts: 2 }),
        note('Nota Técnica 2026.023', { rollout: [] }),
        note('Nota Técnica 2026.024', { rollout: [row('1.00', null, '01/02/2027 01/03/2027')] }),
        note('Nota Técnica 2026.025', { rollout: [row('1.00', null, '31/10//2027')] }),
        note('Nota Técnica 2026.026', { rollout: [row('1.00', null, '31/02/2027')] }),
        note('Nota Técnica 2026.027', { rollout: [row('1.00', null, 'Implementação futura')] }),
        note('Nota Técnica 2021.001', { publishedAt: '2021-05-01' }),
      ],
      TODAY
    );
    expect(production).toEqual([]);
    expect(unread.map((u) => [u.note.name.slice(-8), u.reason])).toEqual([
      ['2026.021', 'queued'],
      ['2026.022', 'failed'],
      ['2026.023', 'no-table'],
      ['2026.024', 'ambiguous'],
      ['2026.025', 'ambiguous'],
      ['2026.026', 'ambiguous'],
    ]);
    expect(names(undated)).toEqual(['NF-e e NFC-e, NT 2026.027']);
  });

  it('o aviso posterior aparece junto da data da NT que ele cita, sem trocar a data', () => {
    const cited = note('Nota Técnica 2026.007 v1.11', {
      rollout: [row('1.11', null, '16/01/2027')],
    });
    const [entry] = buildAgenda([notice(), cited], TODAY).production;
    expect(entry!.date).toBe('2027-01-16');
    expect(entry!.note.notice?.link).toContain('/Avisos/3022');
  });

  it('ignora o aviso de antes da NT, o de outro documento e o de outro número', () => {
    const rollout = [row('1.11', null, '16/01/2027')];
    const noticeOf = (item: NewsItemDTO) =>
      buildAgenda([notice(), item], TODAY).production[0]!.note.notice;
    const later = { publishedAt: '2026-12-15', rollout };
    expect(noticeOf(note('Nota Técnica 2026.007 v1.12', later))).toBeNull();
    expect(noticeOf(note('Nota Técnica 2026.006 v1.00', { rollout }))).toBeNull();
    const cte = { documents: [DocumentType.CTe], rollout };
    expect(noticeOf(note('Nota Técnica 2026.007 v1.00', cte))).toBeNull();
  });

  it('a NT com a data já passada e um aviso recente sai na lista dos avisos', () => {
    const passed = note('Nota Técnica 2026.007 v1.11', {
      rollout: [row('1.11', null, '05/12/2026')],
    });
    expect(names(buildAgenda([notice(), passed], TODAY).noticed)).toEqual([
      'NF-e e NFC-e, NT 2026.007',
    ]);
    expect(buildAgenda([notice(), passed], '2027-06-01').noticed).toEqual([]);
  });
});

describe('daysUntilLabel', () => {
  it('conta os dias até a data, e nada quando só há o mês', () => {
    expect(daysUntilLabel('2026-12-18', TODAY)).toBe('hoje');
    expect(daysUntilLabel('2026-12-19', TODAY)).toBe('amanhã');
    expect(daysUntilLabel('2027-01-18', TODAY)).toBe('em 31 dias');
    expect(daysUntilLabel('2027-01', TODAY)).toBeNull();
  });
});

describe('RSS da agenda', () => {
  const render = (items: NewsItemDTO[], now = '2026-12-18T12:00:00.000Z') =>
    renderTopicFeeds(emptyIncidentArchive(), Date.parse(now), items, SITE).find(
      (f) => f.path === TOPIC_FEEDS.agenda.path
    )!.content;
  const field = (xml: string, tag: string) =>
    [...xml.matchAll(new RegExp(`<item>[\\s\\S]*?<${tag}[^>]*>([^<]+)<`, 'g'))].map((m) => m[1]!);

  it('avisa a data marcada e, no dia, que ela chegou', () => {
    const item = note('Nota Técnica 2026.011 v1.00', {
      rollout: [row('1.00', 'Até 11/12/2026', '18/12/2026')],
    });
    expect(field(render([item]), 'title')).toEqual([
      'NF-e e NFC-e, NT 2026.011, produção: data prevista para hoje',
      'NF-e e NFC-e, NT 2026.011, homologação: data prevista para hoje',
      'NF-e e NFC-e, NT 2026.011, homologação: até 11/12/2026',
      'NF-e e NFC-e, NT 2026.011, produção: 18/12/2026',
    ]);
  });

  it('na carga inicial, a NT antiga entra com a hora em que foi vista, e a nova com a da leitura', () => {
    const rollout = [row('1.00', null, '18/01/2027')];
    const at = (rolloutReadAt: string) =>
      field(render([note('Nota Técnica 2026.011', { rollout, rolloutReadAt })]), 'pubDate')[0];
    expect(at('2026-12-17T10:00:00.000Z')).toBe('Tue, 01 Dec 2026 12:00:00 GMT');
    expect(at('2026-12-01T18:00:00.000Z')).toBe('Tue, 01 Dec 2026 18:00:00 GMT');
  });

  it('a data que já tinha passado quando a NT foi vista não vira item', () => {
    const old = note('Nota Técnica 2026.011', { rollout: [row('1.00', null, '05/10/2026')] });
    expect(field(render([old]), 'title')).toEqual([]);
  });

  it('a NT republicada com a mesma data mantém o guid', () => {
    const guid = (title: string) =>
      field(render([note(title, { rollout: [row('1.00', null, '18/01/2027')] })]), 'guid');
    expect(guid('Nota Técnica 2026.011 v1.01')).toEqual(guid('Nota Técnica 2026.011 v1.00'));
  });

  it('o aviso de data trocada também entra, com o link dele', () => {
    const xml = render([notice()]);
    expect(field(xml, 'title')[0]).toContain('Aviso do portal sobre datas');
    expect(field(xml, 'link')).toEqual(['https://dfe-portal.svrs.rs.gov.br/Nfe/Avisos/3022']);
  });
});

describe('data de uma versão anterior da NT', () => {
  const item = note('Nota Técnica 2026.011 v1.10', {
    rollout: [row('1.00', null, '18/01/2027'), row('1.10', null, '01/03/2027')],
  });
  const now = Date.parse('2026-12-18T12:00:00.000Z');

  it('sai marcada no calendário e no RSS, e a da versão atual não', () => {
    const ics = renderAgendaCalendar([item], now, SITE).replace(/\r\n /g, '');
    expect(ics.match(/^SUMMARY:.*$/gm)).toEqual([
      'SUMMARY:NF-e e NFC-e\\, NT 2026.011: produção (data da versão 1.00)',
      'SUMMARY:NF-e e NFC-e\\, NT 2026.011: produção',
    ]);
    expect(ics.match(/Data da linha da versão 1\.00/g)).toHaveLength(1);

    const rss = renderTopicFeeds(emptyIncidentArchive(), now, [item], SITE).find(
      (f) => f.path === TOPIC_FEEDS.agenda.path
    )!.content;
    expect(rss).toContain('produção: 18/01/2027 (data da versão 1.00)<');
    expect(rss).toContain('produção: 01/03/2027<');
  });
});

describe('renderAgendaCalendar', () => {
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  const unfold = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n');

  it('traz um evento de dia inteiro por data, com UID estável', () => {
    const item = note('Nota Técnica 2026.011 v1.00', {
      rollout: [row('1.00', null, 'Até 31/01/2027', 'Eventos, novos; vários')],
      rolloutReadAt: '2026-12-02T10:00:00.000Z',
    });
    const lines = unfold(renderAgendaCalendar([item], now, SITE));
    expect(lines).toContain('UID:nfe-2026.011-production-2027-01-31@monitor-sefaz');
    expect(lines).toContain('DTSTAMP:20261202T100000Z');
    expect(lines).toContain('DTSTART;VALUE=DATE:20270131');
    expect(lines).toContain('DTEND;VALUE=DATE:20270201');
    expect(lines).toContain('SUMMARY:NF-e e NFC-e\\, NT 2026.011: produção (até este dia)');
    expect(lines.find((l) => l.startsWith('DESCRIPTION:'))).toContain(
      'v1.00: Eventos\\, novos\\; vários\\nData prevista'
    );
  });

  it('avisa no título quando um aviso posterior mexe na data', () => {
    const item = note('Nota Técnica 2026.007', { rollout: [row('1.00', null, '16/01/2027')] });
    const ics = unfold(renderAgendaCalendar([notice(), item], now, SITE)).join('\n');
    expect(ics).toContain('(confira: há aviso posterior)');
    expect(ics).toContain('Avisos/3022');
  });

  it('deixa de fora o que só tem o mês e o que passou há mais de 90 dias', () => {
    const item = note('Nota Técnica 2026.006', {
      rollout: [row('1.00', '02/2027', '03/2027'), row('1.01', '01/06/2026', null)],
    });
    expect(renderAgendaCalendar([item], now, SITE)).not.toContain('BEGIN:VEVENT');
  });

  it('usa CRLF e dobra as linhas em até 75 octetos, também com acento', () => {
    const item = note('Nota Técnica 2026.011', {
      rollout: [row('1.00', null, '18/01/2027', 'Alteração de validação '.repeat(6))],
    });
    const ics = renderAgendaCalendar([item], now, SITE);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    for (const line of ics.split('\r\n')) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
  });
});
