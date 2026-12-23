import { DocumentType } from '@monitor-sefaz/catalog';
import { parseSvrsPublications } from '@monitor-sefaz/core';
import { describe, expect, it } from 'vitest';
import { readOutages } from '../src/outageText.js';
import { noticeFixture, pageOf } from './svrsNotices.js';

const fixture = (name: Parameters<typeof noticeFixture>[0], doc: DocumentType) =>
  readOutages(parseSvrsPublications(noticeFixture(name), pageOf(doc).url), doc);

/** Um aviso de 22/12/2026, e o que se leu dele: as paradas, "aviso" ou "nada". */
function read(title: string, summary = ''): string | string[] {
  const { outages, notices } = readOutages(
    [{ title, summary, publishedAt: '2026-12-22', link: 'https://x/1', agency: 'SVRS' }],
    DocumentType.NFe
  );
  if (outages.length === 0) return notices.length > 0 ? 'aviso' : 'nada';
  return outages.map((o) =>
    [o.date, o.start ?? '?', o.end ?? '?'].join(' ').replace(/:00\.000/g, '')
  );
}

describe('readOutages nos avisos reais do SVRS', () => {
  it('lê a data, o começo e a duração', () => {
    const { outages } = fixture('nfce', DocumentType.NFCe);
    expect(outages).toEqual([
      {
        id: '2956-20250920',
        title: 'Manutenção Data Center SVRS',
        link: 'https://dfe-portal.svrs.rs.gov.br/Nfce/Avisos/2956',
        agency: 'SVRS',
        documents: ['NFCe'],
        publishedAt: '2025-09-19',
        text: expect.stringMatching(/^Será executada em 20\/09\/2025/),
        date: '2025-09-20',
        start: '2025-09-20T03:00:00.000Z',
        end: '2025-09-20T08:00:00.000Z',
      },
      expect.objectContaining({
        id: '2945-20250427',
        documents: ['NFe', 'NFCe'],
        start: '2025-04-27T10:00:00.000Z',
        end: '2025-04-27T12:00:00.000Z',
      }),
    ]);
  });

  it('lê o mês por extenso e deixa de fora os documentos que o aviso diz não serem afetados', () => {
    expect(fixture('cte', DocumentType.CTe).outages).toEqual([
      expect.objectContaining({
        id: '2953-20250831',
        documents: ['CTe', 'MDFe', 'BPe', 'NFCom', 'NF3e'],
        start: '2025-08-31T10:00:00.000Z',
        end: '2025-08-31T12:00:00.000Z',
      }),
    ]);
    expect(fixture('mdfe', DocumentType.MDFe).outages).toEqual([
      expect.objectContaining({
        id: '4-20170514',
        start: '2017-05-14T10:00:00.000Z',
        end: '2017-05-14T14:00:00.000Z',
      }),
    ]);
  });

  it('entende "às 24hs do dia 08/02/2018" como o começo do dia 9, e "cinco (5) minutos"', () => {
    const { outages } = fixture('bpe', DocumentType.BPe);
    expect(outages.find((o) => o.id.startsWith('51-'))).toMatchObject({
      date: '2018-02-09',
      start: '2018-02-09T03:00:00.000Z',
      end: '2018-02-09T03:05:00.000Z',
    });
    // "EM 14-JUL-2019" no título, e o horário no texto.
    expect(outages.find((o) => o.id.startsWith('145-'))).toMatchObject({
      date: '2019-07-14',
      start: '2019-07-14T10:00:00.000Z',
    });
  });

  it('não vira parada: data sem ano, paralisação que não afeta a autorização', () => {
    expect(fixture('cte', DocumentType.CTe).notices.map((n) => n.title)).toEqual([
      'Bloqueio Provisório de Complementar e Substituição',
    ]);
    const nfe = fixture('nfe', DocumentType.NFe);
    expect(nfe.notices.map((n) => n.title)).toEqual(['CNPJ Alfanumérico: operação normal']);
    expect(nfe.outages.map((o) => o.id)).toEqual(['2944-20250427']);
  });

  it('ignora o aviso que não é de parada, mesmo com "intermitência" e uma data', () => {
    const { outages, notices } = fixture('mdfe', DocumentType.MDFe);
    expect([...outages, ...notices].map((n) => n.title)).not.toContain('Novo Uso Indevido MDF-e');
  });
});

describe('readOutages em outras redações', () => {
  it('separa uma lista de datas em uma parada por dia', () => {
    expect(
      read(
        'PARADA PROGRAMADA - Datas: 27/12/2026, 03/01/2027 E 10/01/2027',
        'Nesses dias serão executadas paradas. A indisponibilidade prevista é de no máximo 1 (uma) hora entre as 07 h e 08 h.'
      )
    ).toEqual([
      '2026-12-27 2026-12-27T10:00Z 2026-12-27T11:00Z',
      '2027-01-03 2027-01-03T10:00Z 2027-01-03T11:00Z',
      '2027-01-10 2027-01-10T10:00Z 2027-01-10T11:00Z',
    ]);
  });

  it('lê a parada que vira o dia', () => {
    const night = ['2027-01-09 2027-01-10T01:00Z 2027-01-10T09:00Z'];
    expect(read('Parada', 'A parada será das 22h de 09/01/2027 às 6h de 10/01/2027.')).toEqual(
      night
    );
    expect(
      read('Parada', 'A parada começa em 09/01/2027 às 22:00 até 10/01/2027 às 06:00.')
    ).toEqual(night);
    expect(read('Parada', 'No dia 27/12/2026, das 23h às 2h30, parada.')).toEqual([
      '2026-12-27 2026-12-28T02:00Z 2026-12-28T05:30Z',
    ]);
  });

  it('fica só com o dia quando o horário não é claro', () => {
    expect(read('Parada', 'Em 27/12/2026 a parada tem término às 9h.')).toEqual(['2026-12-27 ? ?']);
    expect(read('Parada', 'Parada em 27/12/2026, das 7h às 9h, e outra das 14h às 15h.')).toEqual([
      '2026-12-27 ? ?',
    ]);
    expect(
      read('Parada', 'Em 27/12/2026, a partir das 7h, com duração de 2 horas e 30 minutos, parada.')
    ).toEqual(['2026-12-27 2026-12-27T10:00Z ?']);
  });

  it.each([
    ['data sem o ano', 'Haverá parada no dia 27/12, das 7h às 9h.'],
    ['a data completa é outra', 'Conforme aviso de 23/12/2026, haverá parada no dia 27/12.'],
    ['um dia sem o mês', 'Parada em 26 e 27/12/2026, das 7h às 9h.'],
    ['um período', 'Parada de 10/01/2027 a 12/01/2027.'],
    ['entre duas datas', 'Paradas entre 10/01/2027 e 12/01/2027.'],
    ['um prazo', 'A instabilidade pode ocorrer até 27/12/2026.'],
    ['duas datas soltas', 'Paradas em 10/01/2027 às 7h e 17/01/2027 às 8h.'],
    ['data que não existe', 'Parada em 31/02/2027.'],
    ['data antes do aviso', 'Parada em 10/01/2026, das 7h às 8h.'],
    ['já aconteceu', 'Em 22/12/2026 houve indisponibilidade das 7h às 9h.'],
    ['só homologação', 'Parada do ambiente de homologação em 27/12/2026, das 7h às 9h.'],
    ['adiada', 'A manutenção de 27/12/2026 foi adiada para 03/01/2027.'],
  ])('não afirma nada na dúvida: %s', (_, body) => {
    expect(read('Parada programada', body)).toBe('aviso');
  });

  it('não confunde manter uma data com parar o ambiente', () => {
    expect(read('Manutenção da data de 04/01/2027 para a NT 2026.004')).toBe('nada');
    expect(read('NT 2026.004 em produção em 04/01/2027')).toBe('nada');
  });

  it('a parada desmarcada por um aviso mais novo volta a ser só aviso', () => {
    const entry = (n: number, title: string, summary: string, publishedAt: string) => ({
      title,
      summary,
      publishedAt,
      link: `https://x/${n}`,
      agency: 'SVRS',
    });
    const announced = entry(1, 'Parada', 'Parada em 27/12/2026, das 7h às 9h.', '2026-12-22');
    const other = entry(2, 'Outra parada', 'Parada em 03/01/2027, das 7h às 9h.', '2026-12-22');
    const { outages, notices } = readOutages(
      [entry(3, 'Cancelada a parada de 27/12/2026', '', '2026-12-24'), other, announced],
      DocumentType.NFe
    );
    expect(outages.map((o) => o.id)).toEqual(['2-20270103']);
    expect(notices.map((n) => n.link)).toEqual(['https://x/3', 'https://x/1']);

    // Sem dizer qual, põe em dúvida todas as anteriores.
    const vague = entry(3, 'Manutenção programada cancelada', '', '2026-12-24');
    expect(readOutages([vague, other, announced], DocumentType.NFe).outages).toEqual([]);
  });
});
