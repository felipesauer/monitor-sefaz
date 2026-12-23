import { DocumentType } from '@monitor-sefaz/catalog';

/**
 * O id `{document}:{uf}` como o status o traz, a partir do que o cliente escreveu:
 * `nfe:sp` vira `NFe:SP`. O que não é documento conhecido volta como veio, e quem
 * chamou responde que o serviço não existe.
 */
export function normalizeServiceId(raw: string): string {
  const split = raw.indexOf(':');
  if (split < 0) return raw;
  const wanted = raw.slice(0, split);
  const document = Object.values(DocumentType).find(
    (d) => d.toLowerCase() === wanted.toLowerCase()
  );
  return `${document ?? wanted}:${raw.slice(split + 1).toUpperCase()}`;
}
