import { existsSync, readFileSync } from 'node:fs';

/** O que a validação dos registros precisa saber de um schema do contrato. */
interface RecordSchema<T> {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
}

/** Onde os descartes são registrados; nos testes, uma lista. */
export type Warn = (message: string) => void;

const warnOnConsole: Warn = (message) => console.warn(message);

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Lê um arquivo de estado da coleta (os JSONs que ela completa e publica de volta).
 * Ausente, devolve `empty`. Um arquivo que não abre recomeça do vazio com um aviso no
 * log: lançar aqui prenderia a coleta para sempre, porque o cache do Actions
 * devolveria o mesmo arquivo na rodada seguinte.
 *
 * `read` recebe o objeto lido e devolve o estado, ou `null` quando o arquivo inteiro
 * não serve. Cabe a ele descartar só os registros inválidos (`keepValid`): o que ele
 * devolver é gravado por cima do arquivo publicado.
 */
export function loadStateFile<T>(
  path: string,
  empty: () => T,
  read: (raw: Record<string, unknown>, dropped: (what: string, count: number) => void) => T | null,
  warn: Warn = warnOnConsole
): T {
  if (!existsSync(path)) return empty();
  const name = path.split(/[\\/]/).at(-1);
  try {
    const raw: unknown = JSON.parse(readFileSync(path, 'utf8'));
    const value = isRecord(raw)
      ? read(raw, (what, count) => {
          if (count > 0) warn(`${name}: ${count} ${what} fora do formato, descartado(s).`);
        })
      : null;
    if (value !== null) return value;
    warn(`${name}: formato desconhecido; recomeçando vazio.`);
  } catch (err) {
    warn(
      `${name}: não deu para ler (${err instanceof Error ? err.message : String(err)}); recomeçando vazio.`
    );
  }
  return empty();
}

/** Os registros que passam no schema e quantos ficaram de fora. */
export function keepValid<T>(
  schema: RecordSchema<T>,
  records: readonly unknown[]
): { valid: T[]; dropped: number } {
  const valid: T[] = [];
  for (const record of records) {
    const parsed = schema.safeParse(record);
    if (parsed.success) valid.push(parsed.data);
  }
  return { valid, dropped: records.length - valid.length };
}

/** O campo de texto do arquivo, ou `fallback` quando ele falta ou é de outro tipo. */
export function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** O JSON do arquivo, ou `null` se ele faltar ou não der para ler. */
export function readJsonOrNull(path: string): unknown {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}
