type Schemas = typeof import('./schemas.js');

let loading: Promise<Schemas> | undefined;

/** Os schemas Zod, baixados na primeira vez que alguém precisa deles. */
export function loadSchemas(): Promise<Schemas> {
  loading ??= import('./schemas.js');
  return loading;
}
