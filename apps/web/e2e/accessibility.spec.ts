import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, incidentsFixture, nfseFixture, statusFixture, test } from './fixtures.js';

/** As páginas do menu e uma de cada tipo do resto do site. */
const PAGES: readonly [name: string, path: string][] = [
  ['Painel', ''],
  ['Contingência', 'contingencia/'],
  ['Ocorrências', 'ocorrencias/'],
  ['Disponibilidade', 'disponibilidade/'],
  ['Notícias', 'noticias/'],
  ['Agenda', 'agenda/'],
  ['Integrações', 'integracoes/'],
  ['Relatórios', 'relatorios/'],
  ['BP-e', 'bpe/'],
  ['NFS-e Nacional', 'nfse-nacional/'],
  ['Página do estado', 'sefaz-mt/'],
  ['Página do autorizador', 'svrs/'],
  ['Quadro embutível', 'embed.html?uf=MT'],
  ['Quadro da NFS-e Nacional', 'embed.html?doc=nfse'],
];

/** WCAG 2.2, níveis A e AA, e as boas práticas do axe (a marcação `<main>`, por exemplo). */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** O que o axe acusa na página aberta, uma linha por elemento: "regra: trecho do HTML". */
async function violations(page: Page): Promise<string[]> {
  const { violations: found } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
  return found.flatMap((rule) => rule.nodes.map((n) => `${rule.id}: ${n.html.slice(0, 160)}`));
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`Acessibilidade, tema ${colorScheme === 'light' ? 'claro' : 'escuro'}`, () => {
    // Sem animação: no meio de uma, o axe mede a cor de passagem.
    test.use({ colorScheme, contextOptions: { reducedMotion: 'reduce' } });

    for (const [name, path] of PAGES) {
      test(name, async ({ page }) => {
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForLoadState('networkidle');
        expect(await violations(page)).toEqual([]);
      });
    }

    test('o painel de alertas aberto', async ({ page }) => {
      await page.goto('./');
      await page.getByRole('button', { name: /^Receber alertas/ }).click();
      const panel = page.getByRole('dialog', { name: 'Receber alertas' });
      await expect(panel.getByRole('button', { name: 'AC, Acre' })).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('as listas dos filtros abertas', async ({ page }) => {
      const lists: [path: string, name: string][] = [
        ['ocorrencias/', 'Estado'],
        ['contingencia/', 'Estado'],
        ['./', 'Outros documentos'],
      ];
      for (const [path, name] of lists) {
        await page.goto(path);
        await page.getByRole('combobox', { name }).click();
        await expect(page.getByRole('listbox')).toBeVisible();
        expect(await violations(page), path).toEqual([]);
      }
    });

    test('o registro de uma ocorrência', async ({ page }) => {
      const fixed = incidentsFixture();
      await page.route('**/data/incidents.json', (r) => r.fulfill({ json: fixed }));
      await page.goto('ocorrencias/');
      await page.getByRole('link', { name: /^Ver registro de CT-e · SEFAZ-MT/ }).click();
      await expect(page.getByText('40 min', { exact: true }).first()).toBeVisible();
      expect(await violations(page)).toEqual([]);
    });

    test('com a leitura velha, o aviso dá para ler', async ({ page }) => {
      const old = new Date(Date.now() - 2 * 60 * 60_000);
      await page.route('**/data/status.json', (r) => r.fulfill({ json: statusFixture(old) }));
      await page.route('**/data/nfse.json', (r) => r.fulfill({ json: nfseFixture(old) }));
      const warnings: [path: string, text: RegExp][] = [
        ['sefaz-mt/', /Sem coleta nova há/],
        ['nfse-nacional/', /Sem medição nova há/],
        ['embed.html?uf=MT', /Dados desatualizados/],
      ];
      for (const [path, text] of warnings) {
        await page.goto(path);
        await expect(page.getByText(text).first()).toBeVisible();
        expect(await violations(page), path).toEqual([]);
      }
    });
  });
}
