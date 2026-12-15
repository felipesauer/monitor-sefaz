import { test as base, expect } from '@playwright/test';

/**
 * Snapshot fixo servido no lugar do `data/status.json`: o teste não depende dos
 * JSONs congelados do repositório nem da coleta. Em MT o CT-e está fora do ar.
 */
export function statusFixture(now = new Date()) {
  const service = (document: string, uf: string, state: string, cStat: number | null) => ({
    id: `${document}:${uf}`,
    document,
    uf,
    authorizer: uf,
    environment: 'production',
    state,
    cStat,
    xMotivo: null,
    latencyMs: 120,
    source: 'svrs',
    error: null,
    checkedAt: now.toISOString(),
  });
  return {
    environment: 'production',
    generatedAt: now.toISOString(),
    services: [
      service('NFe', 'MT', 'OPERATIONAL', 107),
      service('NFCe', 'MT', 'OPERATIONAL', 107),
      service('CTe', 'MT', 'DOWN', 109),
      service('MDFe', 'MT', 'OPERATIONAL', 107),
      service('NFe', 'SP', 'OPERATIONAL', 107),
    ],
  };
}

/**
 * Arquivo de ocorrências fixo: o CT-e de MT caiu há 2 horas e voltou depois de
 * 40 minutos, e a NF-e de SP segue instável há 10 minutos.
 */
export function incidentsFixture(now = new Date()) {
  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  return {
    v: 1,
    since: ago(60 * 24 * 10),
    updatedAt: now.toISOString(),
    runs: [
      { id: 'CTe:MT', authorizer: 'MT', state: 'DOWN', start: ago(120), end: ago(80) },
      { id: 'NFe:SP', authorizer: 'SP', state: 'SLOWDOWN', start: ago(10), end: null },
    ],
  };
}

/**
 * `page` com o status fixo e com a lista de erros de JavaScript não tratados da
 * página, que todo teste confere no fim: nenhuma tela pode quebrar.
 */
export const test = base.extend<{ pageErrors: Error[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: Error[] = [];
      page.on('pageerror', (err) => errors.push(err));
      await page.route('**/data/status.json', (route) => route.fulfill({ json: statusFixture() }));
      await page.route('**/data/incidents.json', (route) =>
        route.fulfill({ json: incidentsFixture() })
      );
      await use(errors);
      expect(errors.map((e) => e.message)).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
