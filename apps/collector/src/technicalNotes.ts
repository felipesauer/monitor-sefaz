import {
  type NotificationEventDTO,
  type TechnicalNoteDTO,
  type TechnicalNotesFileDTO,
} from '@monitor-sefaz/contracts';
import type { TechnicalNote } from '@monitor-sefaz/core';

/** Chave de identidade de uma NT (título + link) para dedup entre coletas. */
function noteKey(n: { title: string; link: string | null }): string {
  return `${n.title}|${n.link ?? ''}`;
}

/**
 * Conserta um título salvo com mojibake: até dez/2026 a lista de NTs (que vem em
 * UTF-8) era decodificada como latin-1, e "Técnica" ficava "TÃ©cnica". Um espaço
 * não separável (C2 A0) virava "Â" + NBSP, e o parser trocava o NBSP por espaço
 * comum, deixando um "Â" solto antes do espaço; esse "Â" sai primeiro. Só troca
 * quando o texto tem a marca do erro e a volta é UTF-8 válido; fora isso devolve
 * o título como está.
 */
export function repairMojibake(title: string): string {
  if (!/[ÃÂ][\u0080-\u00bf]|Â\s/.test(title)) return title;
  const bytes = Buffer.from(title.replace(/Â(?=\s)/g, ''), 'latin1');
  const repaired = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  return repaired.includes('\ufffd') ? title : repaired;
}

/** Resultado do reconcile: arquivo atualizado + as NTs realmente novas. */
export interface TechnicalNotesDiff {
  readonly file: TechnicalNotesFileDTO;
  readonly fresh: TechnicalNoteDTO[];
}

/**
 * Reconcilia as notas raspadas com as já conhecidas: retorna o arquivo atualizado
 * (conhecidas + novas, preservando o `firstSeenAt` das antigas) e a lista das NTs
 * que são NOVAS nesta coleta — a base do evento TECHNICAL_NOTE. Função pura.
 */
export function reconcileTechnicalNotes(
  known: TechnicalNotesFileDTO,
  scraped: readonly TechnicalNote[],
  now: string
): TechnicalNotesDiff {
  // Os títulos salvos antes da correção do charset são consertados antes de
  // comparar; sem isso toda NT antiga voltaria como "nova" (e notificaria).
  const repaired = known.notes.map((n) => ({ ...n, title: repairMojibake(n.title) }));
  const knownByKey = new Map(repaired.map((n) => [noteKey(n), n]));
  const fresh: TechnicalNoteDTO[] = [];

  for (const s of scraped) {
    if (!knownByKey.has(noteKey(s))) {
      const dto: TechnicalNoteDTO = { title: s.title, link: s.link, firstSeenAt: now };
      knownByKey.set(noteKey(s), dto);
      fresh.push(dto);
    }
  }

  return {
    file: { updatedAt: now, notes: [...knownByKey.values()] },
    fresh,
  };
}

/** Traduz as NTs novas em eventos de notificação TECHNICAL_NOTE. */
export function technicalNoteEvents(
  fresh: readonly TechnicalNoteDTO[],
  occurredAt: string
): NotificationEventDTO[] {
  return fresh.map((n) => ({
    type: 'TECHNICAL_NOTE' as const,
    occurredAt,
    payload: { title: n.title, link: n.link },
  }));
}
