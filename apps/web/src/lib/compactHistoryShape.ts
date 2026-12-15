import type { CompactHistoryDTO } from '@monitor-sefaz/contracts';

function isRecordOfArrays(value: unknown): value is Record<string, unknown[]> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const v of Object.values(value)) {
    if (!Array.isArray(v)) return false;
    for (const item of v) {
      if (!Array.isArray(item) || typeof item[0] !== 'number') return false;
    }
  }
  return true;
}

/**
 * Confere o formato do histórico compacto sem o zod. São ~400 KB com mais de
 * 200 séries, e o parse completo do zod montava uma cópia de cada segmento no
 * carregamento da home; aqui só se confere a estrutura, que é o que a expansão
 * usa. Formato errado lança, como o parse, para quem chama cair na reserva.
 */
export function asCompactHistory(raw: unknown): CompactHistoryDTO {
  const h = raw as Partial<CompactHistoryDTO> | null;
  if (
    !h ||
    h.v !== 1 ||
    typeof h.updatedAt !== 'string' ||
    typeof h.from !== 'string' ||
    typeof h.stepMs !== 'number' ||
    !isRecordOfArrays(h.segments) ||
    !isRecordOfArrays(h.latency)
  ) {
    throw new Error('histórico compacto em formato inesperado');
  }
  return h as CompactHistoryDTO;
}
