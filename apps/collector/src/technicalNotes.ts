import {
  compareTechnicalNotes,
  technicalNoteSchema,
  type NotificationEventDTO,
  type TechnicalNoteDTO,
  type TechnicalNotesFileDTO,
} from '@monitor-sefaz/contracts';
import { DocumentType } from '@monitor-sefaz/catalog';
import type { TechnicalNote } from '@monitor-sefaz/core';
import { burstPayload, MAX_PUBLICATIONS_PER_READ } from './burst.js';
import { normalizeLink } from './normalizeLink.js';
import { stringOr, keepValid, loadStateFile, type Warn } from './stateFile.js';

/**
 * Lê o technical-notes.json da coleta anterior, sem as notas que não validam;
 * ausente ou ilegível, começa vazio.
 */
export function loadTechnicalNotes(path: string, warn?: Warn): TechnicalNotesFileDTO {
  const epoch = new Date(0).toISOString();
  return loadStateFile(
    path,
    () => ({ updatedAt: epoch, notes: [] }),
    (raw, dropped) => {
      if (!Array.isArray(raw.notes)) return null;
      const { valid: notes, dropped: invalid } = keepValid(technicalNoteSchema, raw.notes);
      dropped('nota(s)', invalid);
      return { updatedAt: stringOr(raw.updatedAt, epoch), notes };
    },
    warn
  );
}

/**
 * Documento de uma NT salva. Os arquivos de antes de dez/2026 só tinham a lista
 * da NF-e e não guardavam o documento: ausente, é NF-e.
 */
function documentOf(n: { document?: string }): string {
  return n.document ?? DocumentType.NFe;
}

/**
 * Chave de identidade de uma NT (documento + título + link) para dedup entre coletas.
 * O link vai normalizado, como no feed de notícias: se o portal pendurar nele o
 * `AspxAutoDetectCookieSupport`, a lista inteira não volta como nova.
 */
function noteKey(n: { title: string; link: string | null; document?: string }): string {
  return `${documentOf(n)}|${n.title}|${n.link ? normalizeLink(n.link) : ''}`;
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

/**
 * Diz se `saved` é o mesmo link que `scraped` salvo sem o "+". Até dez/2026 o
 * parser tirava o espaço que o portal escreve no lugar do "+" do código do
 * arquivo (`conteudo=tPfSKHC+1jQ=` saía `conteudo=tPfSKHC1jQ=`), e o link
 * salvo não abria a NT. Com o "+" de volta, o link novo substitui o salvo.
 */
export function isLinkWithoutPlus(saved: string | null, scraped: string | null): boolean {
  return (
    saved != null &&
    scraped != null &&
    scraped.includes('+') &&
    !saved.includes('+') &&
    saved === scraped.replace(/\+/g, '')
  );
}

/** Publicada há mais tempo que isto, a NT que só agora apareceu não vira aviso. */
const MAX_ANNOUNCE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** Resultado do reconcile: arquivo atualizado + as NTs realmente novas. */
export interface TechnicalNotesDiff {
  readonly file: TechnicalNotesFileDTO;
  readonly fresh: TechnicalNoteDTO[];
}

/**
 * Reconcilia as notas raspadas com as já conhecidas: retorna o arquivo atualizado
 * (conhecidas + novas, preservando o `firstSeenAt` das antigas, da mais recente
 * para a mais antiga) e a lista das NTs que são NOVAS nesta coleta: a base do
 * evento TECHNICAL_NOTE. Função pura.
 *
 * A primeira leitura de um documento (nenhuma NT dele no arquivo) só semeia: as
 * notas entram no arquivo mas não contam como novas, senão a lista inteira do
 * portal viraria uma rajada de notificações. Daí em diante, o que aparecer é novo, menos
 * a NT publicada há mais de 30 dias: é antiga, e só a leitura ou o portal mudou.
 */
export function reconcileTechnicalNotes(
  known: TechnicalNotesFileDTO,
  scraped: readonly TechnicalNote[],
  now: string
): TechnicalNotesDiff {
  // Os títulos salvos antes da correção do charset são consertados antes de
  // comparar; sem isso toda NT antiga voltaria como "nova" (e notificaria).
  const repaired: TechnicalNoteDTO[] = known.notes.map((n) => {
    const note: TechnicalNoteDTO = {
      ...n,
      title: repairMojibake(n.title),
      document: documentOf(n) as TechnicalNoteDTO['document'],
    };
    // O link salvo sem o "+" volta a ser o do portal; a NT não conta como nova.
    const fixed = scraped.find(
      (s) =>
        s.document === note.document &&
        s.title === note.title &&
        isLinkWithoutPlus(note.link, s.link)
    );
    return fixed ? { ...note, link: fixed.link } : note;
  });
  const knownByKey = new Map(repaired.map((n) => [noteKey(n), n]));
  const knownDocuments = new Set(repaired.map((n) => documentOf(n)));
  const fresh: TechnicalNoteDTO[] = [];

  for (const s of scraped) {
    const key = noteKey(s);
    const existing = knownByKey.get(key);
    if (existing) {
      // A data de publicação só passou a ser guardada em dez/2026: preenche.
      if (existing.publishedAt == null && s.publishedAt) {
        knownByKey.set(key, { ...existing, publishedAt: s.publishedAt });
      }
      continue;
    }
    const dto: TechnicalNoteDTO = {
      title: s.title,
      link: s.link,
      firstSeenAt: now,
      document: s.document,
      publishedAt: s.publishedAt,
    };
    knownByKey.set(key, dto);
    const old =
      s.publishedAt !== null && Date.parse(now) - Date.parse(s.publishedAt) > MAX_ANNOUNCE_AGE_MS;
    if (knownDocuments.has(s.document) && !old) {
      fresh.push(dto);
    }
  }

  const notes = [...knownByKey.values()].sort(compareTechnicalNotes);
  return { file: { updatedAt: now, notes }, fresh };
}

/** Traduz as NTs novas em eventos de notificação TECHNICAL_NOTE. */
export function technicalNoteEvents(
  fresh: readonly TechnicalNoteDTO[],
  occurredAt: string
): NotificationEventDTO[] {
  return fresh.map((n) => ({
    type: 'TECHNICAL_NOTE' as const,
    occurredAt,
    payload: { title: n.title, link: n.link, document: n.document ?? DocumentType.NFe },
  }));
}

/**
 * Os mesmos eventos para os canais do notifier, em que cada um vira uma mensagem: com
 * mais de `MAX_PUBLICATIONS_PER_READ` NTs novas de um documento, sai um aviso só,
 * resumido. O aviso no navegador já junta as NTs e recebe a lista inteira.
 */
export function technicalNoteAlerts(
  fresh: readonly TechnicalNoteDTO[],
  occurredAt: string
): NotificationEventDTO[] {
  const documents = [...new Set(fresh.map(documentOf))];
  return documents.flatMap((document): NotificationEventDTO[] => {
    const notes = fresh.filter((n) => documentOf(n) === document);
    if (notes.length <= MAX_PUBLICATIONS_PER_READ) return technicalNoteEvents(notes, occurredAt);
    const payload = { ...burstPayload(notes, 'Notas Técnicas novas'), document };
    return [{ type: 'TECHNICAL_NOTE', occurredAt, payload }];
  });
}
