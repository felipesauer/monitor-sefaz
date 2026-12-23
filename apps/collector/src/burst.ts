/**
 * Mais publicações novas que isto numa leitura não viram um aviso cada: pode ser um lote
 * de verdade (o CONFAZ publica vários Ajustes SINIEF no mesmo dia) ou a fonte que mudou de
 * formato, e tudo parece novo. Nos dois casos, sai um aviso só, resumido.
 */
export const MAX_PUBLICATIONS_PER_READ = 5;

/** Quantos títulos entram no resumo e até onde vai cada um. */
const TITLES_IN_SUMMARY = 3;
const TITLE_MAX = 80;

interface Publication {
  readonly title: string;
  readonly link: string | null;
}

const clip = (title: string): string =>
  title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title;

/**
 * O que muda no `payload` do aviso resumido: o título diz quantas são e cita as
 * primeiras, `link` fica vazio (são várias) e `items` leva a lista inteira, para quem
 * recebe pelo webhook.
 */
export function burstPayload(publications: readonly Publication[], noun: string) {
  const cited = publications.slice(0, TITLES_IN_SUMMARY).map((p) => clip(p.title));
  const rest = publications.length - cited.length;
  return {
    title:
      `${publications.length} ${noun} de uma vez: ${cited.join('; ')}` +
      (rest > 0 ? ` e mais ${rest}` : ''),
    link: null,
    count: publications.length,
    items: publications.map(({ title, link }) => ({ title, link })),
  };
}
