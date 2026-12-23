import { z } from 'zod';

/**
 * A adesão dos municípios à NFS-e Nacional (`nfse-municipalities.json`), tirada da
 * lista oficial de municípios conveniados que o portal gov.br/nfse publica em planilha.
 *
 * Aderir e operar são coisas diferentes: todo município da lista assinou o convênio, mas
 * só o de convênio ativo já opera pelo Sistema Nacional, seja compartilhando as notas do
 * sistema próprio, seja emitindo pelo emissor nacional.
 *
 * - `inactive`: aderiu, mas a lista traz o convênio como não ativo.
 * - `active`: convênio ativo, sem o emissor nacional habilitado pelo município.
 * - `issuer`: convênio ativo e emissor nacional habilitado pelo município.
 */
export const nfseMunicipalityStatusSchema = z.enum(['inactive', 'active', 'issuer']);
export type NfseMunicipalityStatus = z.infer<typeof nfseMunicipalityStatusSchema>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * Um município: nome, estado e início de vigência do convênio (`AAAA-MM-DD`; `null`
 * quando a lista não traz). São mais de 5.500 linhas, por isso a tupla no lugar de um
 * objeto. Num convênio não ativo, a data é só a prevista.
 */
export const nfseMunicipalityRowSchema = z.tuple([
  z.string().min(1),
  nfseMunicipalityStatusSchema,
  isoDay.nullable(),
]);
export type NfseMunicipalityRow = z.infer<typeof nfseMunicipalityRowSchema>;

export const nfseMunicipalitiesFileSchema = z.object({
  v: z.literal(1),
  /** A data da lista oficial (`AAAA-MM-DD`). */
  listDate: isoDay,
  /** Quando a coleta conferiu a fonte pela última vez, com sucesso (ISO 8601). */
  checkedAt: z.string(),
  /** A planilha de onde saíram os dados, no gov.br. */
  sourceUrl: z.url({ protocol: /^https$/, hostname: /^www\.gov\.br$/ }),
  /** Os municípios por UF, em ordem alfabética. */
  ufs: z.record(z.string().regex(/^[A-Z]{2}$/), z.array(nfseMunicipalityRowSchema)),
});
export type NfseMunicipalitiesFileDTO = z.infer<typeof nfseMunicipalitiesFileSchema>;
