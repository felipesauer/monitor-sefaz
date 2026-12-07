/**
 * Decodifica o corpo de uma página de portal pelo charset do header
 * `Content-Type`. Os portais da SEFAZ declaram ISO-8859-1 no `<meta>`, mas parte
 * deles (a lista de Notas Técnicas do portal da NF-e, por exemplo) manda UTF-8 e
 * diz isso no header. Sem charset no header, ou com um que não é UTF-8, segue
 * latin-1, o comportamento de antes.
 */
export function decodePortalBody(data: ArrayBuffer, contentType?: unknown): string {
  const header = typeof contentType === 'string' ? contentType : '';
  const charset = /charset\s*=\s*"?([^";\s]+)/i.exec(header)?.[1]?.toLowerCase();
  const encoding = charset === 'utf-8' || charset === 'utf8' ? 'utf8' : 'latin1';
  return Buffer.from(data).toString(encoding);
}
