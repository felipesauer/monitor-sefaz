/**
 * Escapa um texto para o XML dos feeds e do sitemap. Tira antes os caracteres que o XML 1.0
 * não aceita nem escapados (controle, exceto tab e quebras de linha, e U+FFFE/U+FFFF):
 * um só deles, vindo de texto de portal, invalidava o arquivo inteiro.
 */
export function escapeXml(value: string): string {
  return (
    value
      // eslint-disable-next-line no-control-regex -- os caracteres de controle são o alvo
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}
