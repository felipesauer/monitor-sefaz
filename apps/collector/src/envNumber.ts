/**
 * Lê uma configuração numérica. Um valor que não é um número positivo ("7d", 0, -1) vira o
 * padrão, com um aviso no log: usado como veio, um `NaN` na retenção apagaria o histórico.
 * Vazia é o mesmo que não definida, porque é assim que o Actions passa uma variável que
 * não existe.
 */
export function envNumber(
  name: string,
  fallback: number,
  env: Readonly<Record<string, string | undefined>> = process.env,
  warn: (message: string) => void = console.warn
): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (Number.isFinite(value) && value > 0) return value;
  warn(`${name}="${raw}" não é um número positivo; usando o padrão, ${fallback}.`);
  return fallback;
}
