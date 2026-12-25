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

/** NFS-e Nacional fixa: a Sefin Nacional fora do ar há 20 minutos, o ADN no ar. */
export function nfseFixture(now = new Date()) {
  const step = 15 * 60_000;
  const end = Math.floor(now.getTime() / step) * step + step;
  const api = (id: string, name: string, environment: string, down: boolean) => ({
    id,
    name,
    role: 'Teste.',
    environment,
    url: `https://${id}.nfse.gov.br/docs`,
    status: down ? 'offline' : 'online',
    httpStatus: down ? null : 200,
    handshakeMs: down ? null : 180,
    responseMs: down ? null : 420,
    ...(down ? { detail: 'sem resposta em 15 s' } : {}),
    since: new Date(now.getTime() - 20 * 60_000).toISOString(),
    uptime24h: down ? 0.98 : 1,
    uptime7d: down ? 0.995 : 1,
    strip: 'o'.repeat(94) + (down ? 'xx' : 'oo'),
    latency: Array.from({ length: 96 }, () => (down ? null : 420)),
  });
  return {
    v: 1,
    measuredAt: now.toISOString(),
    start: new Date(end - 24 * 60 * 60_000).toISOString(),
    stepMinutes: 15,
    services: [
      api('sefin', 'Sefin Nacional', 'producao', true),
      api('adn', 'ADN (Ambiente de Dados Nacional)', 'producao', false),
      api('sefin-restrita', 'Sefin Nacional', 'producao-restrita', false),
    ],
  };
}

/** A lista de municípios da NFS-e: dois homônimos e um que só aderiu. */
export function municipalitiesFixture() {
  return {
    v: 1,
    listDate: '2026-11-24',
    checkedAt: new Date().toISOString(),
    sourceUrl: 'https://www.gov.br/nfse/lista.xlsx',
    ufs: {
      AM: [['Fonte Boa', 'inactive', '2026-11-02']],
      PI: [['Bom Jesus', 'issuer', '2026-01-01']],
      RN: [['Bom Jesus', 'active', '2025-12-19']],
      SP: [['São Paulo', 'active', '2026-01-01']],
    },
  };
}

/** Dois relatórios mensais fechados, com dois estados e uma ocorrência longa. */
export function monthlyReportsFixture() {
  const report = (month: string, ufs: [string, number][]) => ({
    month,
    generatedAt: `${month}-28T03:05:00.000Z`,
    firstDay: `${month}-01`,
    lastDay: `${month}-28`,
    days: 28,
    uptime: [9_990, 10_000],
    documents: { NFe: [4_995, 5_000], CTe: [4_995, 5_000] },
    ufs: ufs.map(([uf, up]) => ({
      uf,
      uptime: [up, 5_000],
      documents: { NFe: [up / 2, 2_500], CTe: [up / 2, 2_500] },
      incidents: up === 5_000 ? 0 : 1,
    })),
    incidentCount: 1,
    longestIncidents: [
      {
        document: 'NFe',
        authorizer: 'SVRS',
        ufs: ['AC', 'AL'],
        state: 'DOWN',
        start: `${month}-10T13:00:00.000Z`,
        end: `${month}-10T14:45:00.000Z`,
      },
    ],
    incidentsSince: null,
  });
  return {
    v: 1,
    months: [
      report('2026-10', [
        ['SP', 5_000],
        ['AC', 4_980],
      ]),
      report('2026-11', [
        ['MT', 5_000],
        ['AL', 4_990],
      ]),
    ],
  };
}

/** O bloqueio da política de conteúdo no console: cada navegador escreve de um jeito. */
export const CSP_MESSAGE = /Content[- ]Security[- ]Policy/i;

/**
 * `page` com o status fixo e com a lista de erros de JavaScript não tratados da
 * página, que todo teste confere no fim: nenhuma tela pode quebrar. O que a política de
 * conteúdo (`scripts/csp.js`) bloquear entra na mesma lista.
 */
export const test = base.extend<{ pageErrors: Error[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: Error[] = [];
      page.on('pageerror', (err) => errors.push(err));
      page.on('console', (message) => {
        if (CSP_MESSAGE.test(message.text())) errors.push(new Error(message.text()));
      });
      // A mesma hora nos dois, como numa coleta: com o status mais novo que o arquivo, o site
      // soma a leitura dele, e o CT-e de MT apareceria caindo de novo.
      const now = new Date();
      const [status, incidents] = [statusFixture(now), incidentsFixture(now)];
      await page.route('**/data/status.json', (route) => route.fulfill({ json: status }));
      await page.route('**/data/incidents.json', (route) => route.fulfill({ json: incidents }));
      await page.route('**/data/nfse.json', (route) => route.fulfill({ json: nfseFixture() }));
      await page.route('**/data/nfse-municipalities.json', (route) =>
        route.fulfill({ json: municipalitiesFixture() })
      );
      await page.route('**/data/monthly-reports.json', (route) =>
        route.fulfill({ json: monthlyReportsFixture() })
      );
      // Contagem fixa, e larga: sem isto o número só aparecia quando a API do GitHub
      // respondia ao CI, e o cabeçalho passava ou não da tela conforme a sorte.
      await page.route('https://api.github.com/repos/felipesauer/monitor-sefaz', (route) =>
        route.fulfill({ json: { stargazers_count: 1234 } })
      );
      await use(errors);
      expect(errors.map((e) => e.message)).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
