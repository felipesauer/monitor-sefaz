import {
  AVAILABILITY_URLS,
  readCheckedAt,
  type PageLog,
  type SourceHealth,
} from '@monitor-sefaz/core';

/**
 * Uma linha de log por página da Receita lida na rodada, com a idade da última
 * verificação dela: é o que mostra, nos logs do Actions, se o limite do
 * `AvailabilityCollector` está folgado ou apertado.
 */
export function receitaAges(pages: PageLog, now: number): string[] {
  const urls = new Set(Object.values(AVAILABILITY_URLS).flat());
  return [...urls].map((url) => {
    const host = new URL(url).host;
    const html = pages.get(url);
    if (html === undefined) return `Página da Receita (${host}): sem leitura nesta rodada.`;
    const checkedAt = readCheckedAt(html);
    if (checkedAt === null) return `Página da Receita (${host}): sem a data da verificação.`;
    const seconds = Math.round((now - Date.parse(checkedAt)) / 1000);
    return `Página da Receita (${host}): verificada há ${seconds} s.`;
  });
}

/**
 * Quantos serviços cada fonte trouxe na rodada, e o motivo da que falhou inteira: sem
 * isto, um serviço que some da coleta não deixa rastro de qual fonte faltou.
 */
export function sourceCoverage(sources: readonly SourceHealth[]): string {
  const list = sources.map(
    (s) => `${s.source} ${s.collected}/${s.expected}${s.error ? ` (falhou: ${s.error})` : ''}`
  );
  return `Serviços por fonte: ${list.join(', ')}.`;
}
