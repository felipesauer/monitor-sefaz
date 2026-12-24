type Schemas = typeof import('./schemas.js');

let loading: Promise<Schemas> | undefined;

/** Os schemas Zod, baixados na primeira vez que alguém precisa deles. Uma falha não fica guardada. */
export function loadSchemas(): Promise<Schemas> {
  loading ??= import('./schemas.js').catch((err: unknown) => {
    loading = undefined;
    throw err;
  });
  return loading;
}
