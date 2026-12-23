/**
 * O site está numa instalação própria (Docker), e não no endereço público? Lá a API
 * responde no mesmo endereço do site; no público, ela fica no Worker, em outro.
 */
export function isSelfHosted(
  apiBase: string | undefined = import.meta.env.VITE_API_BASE_URL as string | undefined
): boolean {
  const base = apiBase?.trim();
  if (!base || typeof window === 'undefined') return false;
  return new URL(base, window.location.href).origin === window.location.origin;
}

/**
 * O texto de quando o arquivo de uma aba não existe (404). No site público, `later`
 * diz quando ele aparece. Numa instalação própria, quem monta esses arquivos (a
 * coleta do GitHub Actions) não roda, então esperar não adianta: o texto diz isso.
 * `subject` abre a frase: "As ocorrências não estão disponíveis".
 */
export const missingFileText = (subject: string, later: string): string =>
  isSelfHosted() ? `${subject} nesta instalação do monitor.` : later;
