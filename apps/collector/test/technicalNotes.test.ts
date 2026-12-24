import { describe, it, expect } from 'vitest';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { TechnicalNotesFileDTO } from '@monitor-sefaz/contracts';
import type { TechnicalNote } from '@monitor-sefaz/core';
import {
  isLinkWithoutPlus,
  reconcileTechnicalNotes,
  repairMojibake,
  technicalNoteAlerts,
  technicalNoteEvents,
} from '../src/technicalNotes.js';

const AT = '2026-07-10T00:00:00.000Z';
const LATER = '2026-07-11T00:00:00.000Z';

const note = (
  title: string,
  link: string | null = null,
  document: DocumentType = DocumentType.NFe,
  publishedAt: string | null = null
): TechnicalNote => ({ title, link, document, publishedAt });

describe('reconcileTechnicalNotes', () => {
  it('primeira coleta: semeia o arquivo sem tratar a lista inteira como nova', () => {
    const empty: TechnicalNotesFileDTO = { updatedAt: AT, notes: [] };
    const { file, fresh } = reconcileTechnicalNotes(empty, [note('NT-1'), note('NT-2')], AT);
    expect(fresh).toEqual([]);
    expect(file.notes).toHaveLength(2);
    expect(file.notes[0]!.firstSeenAt).toBe(AT);
  });

  it('documento novo semeia sem notificar; o já conhecido notifica o que aparecer', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT-1', link: 'a', firstSeenAt: AT }],
    };
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [
        note('NT-1', 'a'),
        note('NT-2', 'b'),
        note('NT CT-e 1', 'c', DocumentType.CTe),
        note('NT CT-e 2', 'd', DocumentType.CTe),
      ],
      LATER
    );
    expect(fresh.map((n) => n.title)).toEqual(['NT-2']);
    expect(file.notes).toHaveLength(4);
    expect(file.notes.filter((n) => n.document === DocumentType.CTe)).toHaveLength(2);
  });

  it('o portal pendurar o parâmetro de cookie no link não faz a lista voltar como nova', () => {
    const link = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=tPfSKHC+1jQ=';
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT-1', link, firstSeenAt: AT }],
    };
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [note('NT-1', `${link}&AspxAutoDetectCookieSupport=1`), note('NT-2', `${link}x`)],
      LATER
    );
    expect(fresh.map((n) => n.title)).toEqual(['NT-2']);
    expect(file.notes.find((n) => n.title === 'NT-1')).toMatchObject({ link, firstSeenAt: AT });
  });

  it('a mesma NT em dois documentos conta duas vezes', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [
        { title: 'NT conjunta', link: 'x', firstSeenAt: AT },
        { title: 'NT NF3e', link: 'y', firstSeenAt: AT, document: DocumentType.NF3e },
      ],
    };
    const { file } = reconcileTechnicalNotes(
      known,
      [note('NT conjunta', 'x'), note('NT conjunta', 'x', DocumentType.NF3e)],
      LATER
    );
    expect(file.notes).toHaveLength(3);
  });

  it('preenche a data de publicação das conhecidas e ordena da mais recente', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [
        { title: 'Antiga', link: 'a', firstSeenAt: AT },
        { title: 'Média', link: 'b', firstSeenAt: AT },
      ],
    };
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [
        note('Antiga', 'a', DocumentType.NFe, '2020-01-01'),
        note('Média', 'b', DocumentType.NFe, '2024-05-10'),
        note('Nova', 'c', DocumentType.NFe, '2026-07-11'),
      ],
      LATER
    );
    expect(fresh.map((n) => n.title)).toEqual(['Nova']);
    expect(file.notes.map((n) => n.title)).toEqual(['Nova', 'Média', 'Antiga']);
    expect(file.notes[2]).toMatchObject({ firstSeenAt: AT, publishedAt: '2020-01-01' });
  });

  it('a NT antiga que só agora apareceu entra no arquivo, sem aviso', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT-1', link: null, firstSeenAt: AT }],
    };
    const day = (days: number) =>
      new Date(Date.parse(LATER) - days * 86_400_000).toISOString().slice(0, 10);
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [
        note('NT 2015.002', 'a', DocumentType.NFe, '2016-03-23'),
        note('Há 32 dias', 'b', DocumentType.NFe, day(32)),
        note('Há 22 dias', 'c', DocumentType.NFe, day(22)),
      ],
      LATER
    );
    expect(fresh.map((n) => n.title)).toEqual(['Há 22 dias']);
    expect(file.notes).toHaveLength(4);
  });

  it('coleta seguinte: só a NT inédita é nova, e preserva firstSeenAt das antigas', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT-1', link: null, firstSeenAt: AT }],
    };
    const { file, fresh } = reconcileTechnicalNotes(known, [note('NT-1'), note('NT-2')], LATER);
    expect(fresh.map((n) => n.title)).toEqual(['NT-2']);
    expect(file.notes).toHaveLength(2);
    // a NT-1 mantém o firstSeenAt original
    expect(file.notes.find((n) => n.title === 'NT-1')!.firstSeenAt).toBe(AT);
    expect(file.notes.find((n) => n.title === 'NT-2')!.firstSeenAt).toBe(LATER);
  });

  it('distingue notas de mesmo título mas link diferente', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT', link: 'a', firstSeenAt: AT }],
    };
    const { fresh } = reconcileTechnicalNotes(known, [note('NT', 'a'), note('NT', 'b')], LATER);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]!.link).toBe('b');
  });

  it('nenhuma NT nova quando nada mudou', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'NT-1', link: null, firstSeenAt: AT }],
    };
    const { fresh } = reconcileTechnicalNotes(known, [note('NT-1')], LATER);
    expect(fresh).toEqual([]);
  });
});

describe('technicalNoteEvents', () => {
  it('gera um evento TECHNICAL_NOTE por NT nova com título/link no payload', () => {
    const events = technicalNoteEvents([{ title: 'NT-9', link: 'http://x', firstSeenAt: AT }], AT);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: 'TECHNICAL_NOTE',
      occurredAt: AT,
      payload: { title: 'NT-9', link: 'http://x', document: DocumentType.NFe },
    });
  });
});

describe('technicalNoteAlerts', () => {
  const fresh = (count: number, document: DocumentType) =>
    Array.from({ length: count }, (_, i) => ({
      title: `NT 2026.00${i}`,
      link: `l${i}`,
      firstSeenAt: AT,
      document,
    }));

  it('até 5 NTs novas de um documento, um aviso cada', () => {
    const notes = [...fresh(5, DocumentType.NFe), ...fresh(1, DocumentType.CTe)];
    expect(technicalNoteAlerts(notes, AT)).toEqual(technicalNoteEvents(notes, AT));
  });

  it('acima disso, um aviso resumido por documento', () => {
    const events = technicalNoteAlerts(
      [...fresh(40, DocumentType.NFe), ...fresh(1, DocumentType.CTe)],
      AT
    );
    expect(events.map((e) => [e.payload!.document, e.payload!.title])).toEqual([
      [
        'NFe',
        '40 Notas Técnicas novas de uma vez: NT 2026.000; NT 2026.001; NT 2026.002 e mais 37',
      ],
      ['CTe', 'NT 2026.000'],
    ]);
  });

  it('sem NT nova, nenhum aviso', () => {
    expect(technicalNoteAlerts([], AT)).toEqual([]);
  });
});

describe('repairMojibake', () => {
  it('conserta o título decodificado como latin-1', () => {
    expect(repairMojibake('Nota TÃ©cnica 2026.001 - InformaÃ§Ã£o')).toBe(
      'Nota Técnica 2026.001 - Informação'
    );
  });

  it('tira o "Â" que sobrou de um espaço não separável', () => {
    expect(repairMojibake('Nota TÃ©cnicaÂ 2024.003Â v.1.07')).toBe('Nota Técnica 2024.003 v.1.07');
    expect(repairMojibake('NotaÂ TÃ©cnica 2025.001')).toBe('Nota Técnica 2025.001');
  });

  it('deixa como está um título já correto ou sem acento', () => {
    expect(repairMojibake('Nota Técnica 2026.001')).toBe('Nota Técnica 2026.001');
    expect(repairMojibake('NT 2026.001')).toBe('NT 2026.001');
  });

  it('deixa como está quando a volta não é UTF-8 válido', () => {
    expect(repairMojibake('PreÃ§o Ã')).toBe('PreÃ§o Ã');
  });
});

describe('reconcileTechnicalNotes com títulos salvos com mojibake', () => {
  it('conserta os títulos salvos e não trata as antigas como novas', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [{ title: 'Nota TÃ©cnica 2026.001', link: 'a', firstSeenAt: AT }],
    };
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [note('Nota Técnica 2026.001', 'a'), note('Nota Técnica 2026.002', 'b')],
      LATER
    );
    expect(fresh.map((n) => n.title)).toEqual(['Nota Técnica 2026.002']);
    expect(file.notes).toHaveLength(2);
    expect(file.notes.find((n) => n.link === 'a')).toEqual({
      title: 'Nota Técnica 2026.001',
      link: 'a',
      firstSeenAt: AT,
      document: DocumentType.NFe,
    });
  });
});

describe('reconcileTechnicalNotes com links salvos sem o "+"', () => {
  const BROKEN = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=tPfSKHC1jQ=';
  const FIXED = 'https://www.nfe.fazenda.gov.br/portal/exibirArquivo.aspx?conteudo=tPfSKHC+1jQ=';

  it('troca o link salvo pelo do portal sem tratar a NT como nova', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [
        { title: 'NT 2025.002 v1.60', link: BROKEN, firstSeenAt: AT, document: DocumentType.NFe },
      ],
    };
    const { file, fresh } = reconcileTechnicalNotes(
      known,
      [note('NT 2025.002 v1.60', FIXED, DocumentType.NFe, '2026-12-04')],
      LATER
    );
    expect(fresh).toEqual([]);
    expect(file.notes).toHaveLength(1);
    expect(file.notes[0]).toMatchObject({
      link: FIXED,
      firstSeenAt: AT,
      publishedAt: '2026-12-04',
    });
  });

  it('não mexe em NT de outro documento nem em link que não é o mesmo', () => {
    const known: TechnicalNotesFileDTO = {
      updatedAt: AT,
      notes: [
        { title: 'NT X', link: BROKEN, firstSeenAt: AT, document: DocumentType.CTe },
        { title: 'NT Y', link: 'https://exemplo.org/b', firstSeenAt: AT },
      ],
    };
    const { file } = reconcileTechnicalNotes(
      known,
      [note('NT X', FIXED), note('NT Y', 'https://exemplo.org/b+c')],
      LATER
    );
    expect(file.notes.find((n) => n.document === DocumentType.CTe)!.link).toBe(BROKEN);
    expect(file.notes.some((n) => n.link === 'https://exemplo.org/b')).toBe(true);
  });
});

describe('isLinkWithoutPlus', () => {
  it('reconhece o link salvo sem o "+"', () => {
    expect(isLinkWithoutPlus('a?c=ab1=', 'a?c=a+b1=')).toBe(true);
    expect(isLinkWithoutPlus('a?c=ab1=', 'a?c=ab1=')).toBe(false);
    expect(isLinkWithoutPlus(null, 'a?c=a+b1=')).toBe(false);
    expect(isLinkWithoutPlus('a?c=a+b1=', 'a?c=a+b1=')).toBe(false);
  });
});
