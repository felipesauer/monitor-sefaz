import { describe, it, expect } from 'vitest';
import type { TechnicalNotesFileDTO } from '@monitor-sefaz/contracts';
import type { TechnicalNote } from '@monitor-sefaz/core';
import {
  reconcileTechnicalNotes,
  repairMojibake,
  technicalNoteEvents,
} from '../src/technicalNotes.js';

const AT = '2026-07-10T00:00:00.000Z';
const LATER = '2026-07-11T00:00:00.000Z';

const note = (title: string, link: string | null = null): TechnicalNote => ({ title, link });

describe('reconcileTechnicalNotes', () => {
  it('primeira coleta: todas as notas são novas', () => {
    const empty: TechnicalNotesFileDTO = { updatedAt: AT, notes: [] };
    const { file, fresh } = reconcileTechnicalNotes(empty, [note('NT-1'), note('NT-2')], AT);
    expect(fresh).toHaveLength(2);
    expect(file.notes).toHaveLength(2);
    expect(file.notes[0]!.firstSeenAt).toBe(AT);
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
      payload: { title: 'NT-9', link: 'http://x' },
    });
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
    expect(file.notes[0]).toEqual({ title: 'Nota Técnica 2026.001', link: 'a', firstSeenAt: AT });
  });
});
