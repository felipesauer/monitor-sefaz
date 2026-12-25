import { CSP_MESSAGE, expect, incidentsFixture, test } from './fixtures.js';

test.describe('Painel', () => {
  test('abre com o título e as abas do site', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1, name: 'Monitor SEFAZ' })).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Seções do site' });
    await expect(nav.getByRole('link', { name: 'Painel' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Disponibilidade' })).toBeVisible();
  });

  test('a aba Disponibilidade leva ao ranking mensal', async ({ page }) => {
    await page.goto('./');
    await page
      .getByRole('navigation', { name: 'Seções do site' })
      .getByRole('link', { name: 'Disponibilidade' })
      .click();
    await expect(page).toHaveURL(/\/disponibilidade\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Disponibilidade da SEFAZ por estado' })
    ).toBeVisible();
  });
});

test.describe('Ocorrências', () => {
  test('lista as quedas do arquivo e filtra por estado', async ({ page }) => {
    await page.goto('ocorrencias/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Ocorrências da SEFAZ' })
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: '2 ocorrências no período' })
    ).toBeVisible();
    await page.getByRole('combobox', { name: /^Estado/ }).click();
    await page.getByRole('option', { name: 'Mato Grosso (MT)' }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: '1 ocorrência no período' })
    ).toBeVisible();
    await expect(page.getByText('Tempo médio até voltar').locator('..')).toContainText('40 min');
  });
});

test.describe('Registro de uma ocorrência', () => {
  test('abre pela lista, vale ao recarregar e imprime em preto no branco', async ({ page }) => {
    // Os horários saem do instante do pedido: fixos, o link vale depois de recarregar.
    const fixed = incidentsFixture();
    await page.route('**/data/incidents.json', (route) => route.fulfill({ json: fixed }));
    await page.addInitScript(() => localStorage.setItem('monitor-sefaz:theme', 'dark'));
    await page.goto('ocorrencias/');
    await page.getByRole('link', { name: /^Ver registro de CT-e · SEFAZ-MT/ }).click();
    const title = page.getByRole('heading', {
      level: 1,
      name: 'Registro de ocorrência: CT-e, SEFAZ-MT',
    });
    await expect(title).toBeVisible();
    await expect(title).toBeFocused();
    await expect(page).toHaveURL(/\/ocorrencia\/#CTe-MT-\d{8}T\d{4}Z$/);
    await expect(page).toHaveTitle(/^Ocorrência CT-e SEFAZ-MT /);
    await expect(page.getByText('40 min', { exact: true })).toBeVisible();

    await page.reload();
    await expect(title).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);

    await page.emulateMedia({ media: 'print' });
    await expect(page.getByRole('banner')).toBeHidden();
    await expect(page.getByRole('contentinfo')).toBeHidden();
    await expect(page.getByRole('navigation')).toHaveCount(0);
    await expect(page.getByRole('button')).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Isto não é um documento oficial' })
    ).toBeVisible();
    await expect(page.getByText(/^Endereço deste registro: http/)).toBeVisible();
    await expect(title).toHaveCSS('color', 'rgb(0, 0, 0)');
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  });

  test('avisa quando a ocorrência não está mais no registro', async ({ page }) => {
    await page.goto('ocorrencia/#CTe-MT-20200101T0000Z');
    await expect(
      page.getByRole('heading', { level: 2, name: 'Esta ocorrência não está no registro' })
    ).toBeVisible();
    await page.getByRole('link', { name: 'Ver as ocorrências dos últimos 90 dias' }).click();
    await expect(page).toHaveURL(/\/ocorrencias\/$/);
    await expect(page).toHaveTitle(/^Histórico de quedas/);
  });
});

test.describe('Página da UF', () => {
  test('mostra o serviço com problema no estado', async ({ page }) => {
    await page.goto('sefaz-mt/');
    await expect(
      page.getByRole('heading', { level: 1, name: /Status da SEFAZ-MT agora/ })
    ).toBeVisible();
    await expect(page.getByText(/Há serviços com problema/)).toBeVisible();
    await expect(page.getByText('CT-e (Indisponível)')).toBeVisible();
    await expect(page.getByText(/: 3 de 4 no ar$/)).toBeVisible();
  });
});

test.describe('Quadro embutível', () => {
  test('lista o estado de cada documento da UF pedida', async ({ page }) => {
    await page.goto('embed.html?uf=mt');
    await expect(page.getByRole('heading', { level: 1, name: 'Status da SEFAZ-MT' })).toBeVisible();
    const items = page.getByRole('listitem');
    await expect(items).toHaveCount(4);
    await expect(items.filter({ hasText: 'CT-e' })).toContainText('Indisponível');
    await expect(items.filter({ hasText: 'NF-e' }).first()).toContainText('Operacional');
    await expect(page.getByText(/Atualizado às \d{2}:\d{2} \(Brasília\)/)).toBeVisible();
  });

  test('pede a UF quando ela falta no endereço', async ({ page }) => {
    await page.goto('embed.html');
    await expect(page.getByText('Informe a UF no endereço, por exemplo ?uf=MT.')).toBeVisible();
  });
});

test.describe('Feeds', () => {
  test('o feed RSS da UF é publicado', async ({ request }) => {
    const res = await request.get('sefaz-mt/feed.xml');
    expect(res.ok()).toBe(true);
    expect(await res.text()).toContain('<rss');
  });
});

test.describe('Integrações', () => {
  test('mostra os trechos do estado escolhido e o cabeçalho cabe na tela', async ({ page }) => {
    await page.goto('integracoes/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Leve o status da SEFAZ para o seu sistema' })
    ).toBeVisible();
    await expect(page.getByLabel('RSS da SEFAZ-SP', { exact: true })).toContainText(
      'sefaz-sp/feed.xml'
    );
    await expect(page.getByLabel('Comandos do CLI', { exact: true })).toContainText('status SP');
    for (const width of [1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `rolagem lateral em ${width}px`).toBe(0);
      const nav = page.getByRole('navigation', { name: 'Seções do site' });
      await expect(nav.getByRole('link', { name: 'Integrações' })).toBeInViewport();
    }

    // A linha tem de caber com folga: a barra de rolagem do Windows tira uns 17px, que o
    // Chrome do teste não mostra, e a letra varia um pouco de um sistema para outro.
    await page.setViewportSize({ width: 1280, height: 900 });
    const spill = await page
      .getByRole('banner')
      .locator('> div')
      .evaluate((row) => {
        document.documentElement.style.paddingRight = '32px';
        return row.scrollWidth - row.clientWidth;
      });
    expect(spill, 'folga do cabeçalho em 1280px').toBe(0);
  });
});

test.describe('Receber alertas', () => {
  test('o botão do topo cabe na tela em toda largura e abre o painel', async ({ page }) => {
    await page.goto('./');
    const button = page.getByRole('button', { name: /^Receber alertas/ });
    for (const width of [390, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `rolagem lateral em ${width}px`).toBe(0);
      await expect(button, `botão fora da tela em ${width}px`).toBeInViewport();
    }
    await button.click();
    const panel = page.getByRole('dialog', { name: 'Receber alertas' });
    await expect(panel).toBeVisible();
    await expect(panel).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
});

test.describe('BP-e', () => {
  test('monta o comando do Slack com os assuntos marcados, sem rolagem lateral', async ({
    page,
  }) => {
    await page.goto('bpe/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Como está o BP-e na SEFAZ?' })
    ).toBeVisible();
    const alerts = page.getByRole('region', { name: 'Receba no Slack só o que interessa' });
    await expect(alerts.getByLabel('Comando do Slack: Tudo do BP-e')).toContainText(
      '/feed subscribe http'
    );
    await alerts.getByRole('button', { name: /^Reforma tributária/ }).click();
    await expect(alerts.getByLabel(/^Comando do Slack/)).toHaveCount(3);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });
});

test.describe('Agenda', () => {
  test('abre pela aba, com o calendário e o RSS, sem rolagem lateral', async ({ page }) => {
    await page.goto('noticias/');
    await page
      .getByRole('navigation', { name: 'Seções do site' })
      .getByRole('link', { name: 'Agenda' })
      .click();
    await expect(page).toHaveURL(/\/agenda\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'O que muda nos documentos fiscais, e quando' })
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Calendário (.ics)' })).toBeVisible();
    for (const width of [360, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth
      );
      expect(overflow, `rolagem lateral em ${width}px`).toBe(0);
    }
  });
});

test.describe('NFS-e Nacional', () => {
  test('mostra a Sefin fora do ar e o ADN no ar, sem rolagem lateral', async ({ page }) => {
    await page.goto('nfse-nacional/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'A NFS-e Nacional está no ar?' })
    ).toBeVisible();
    await expect(page.getByText('Sefin Nacional não respondeu na última medição.')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Produção restrita (testes)' })
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });

  test('a busca de municípios funciona só pelo teclado e só baixa a lista quando usada', async ({
    page,
  }) => {
    const asked: string[] = [];
    page.on('request', (req) => {
      if (req.url().includes('nfse-municipalities.json')) asked.push(req.url());
    });
    await page.goto('nfse-nacional/');
    await expect(page.getByText('Sefin Nacional não respondeu na última medição.')).toBeVisible();
    expect(asked).toHaveLength(0);

    const section = page.getByRole('region', { name: 'O seu município já usa a NFS-e Nacional?' });
    await section.getByRole('searchbox', { name: 'Município' }).focus();
    await page.keyboard.type('bom jesus');
    await expect(section.getByRole('status')).toHaveText('2 municípios encontrados.');
    await expect(section.getByText(/^Fonte: lista oficial .* de 24\/11\/2026/)).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.type('piau');
    await page.keyboard.press('Enter');
    await expect(section.getByRole('status')).toHaveText('1 município encontrado.');
    await expect(section.getByText('Sim, desde 01/01/2026')).toBeVisible();
    await page.setViewportSize({ width: 360, height: 740 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
    expect(asked).toHaveLength(1);
  });
});

test.describe('Relatórios mensais', () => {
  test('lista os meses e abre o de um mês sem recarregar a página', async ({ page }) => {
    await page.goto('relatorios/');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Relatórios mensais da SEFAZ' })
    ).toBeVisible();
    const months = page.getByRole('region', { name: 'Meses' }).getByRole('heading', { level: 3 });
    await expect(months).toHaveText(['Novembro de 2026', 'Outubro de 2026']);
    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await page.getByRole('link', { name: /Outubro de 2026/ }).click();
    await expect(page).toHaveURL(/\/relatorios\/2026-10\/$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Relatório de outubro de 2026' })
    ).toBeVisible();
    await expect(page.getByRole('table').getByRole('rowheader').first()).toHaveText('São Paulo');
    await expect(page.getByText('1 h 45 min')).toBeVisible();
    // Navegação de SPA: o marcador sobrevive porque a página não recarregou.
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBe(1);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBe(0);
  });
});

test.describe('Celular', () => {
  // Só o Chromium deixa mudar o tamanho da letra do navegador por fora.
  test.skip(({ browserName }) => browserName !== 'chromium', 'usa uma opção do Chromium');

  // A letra grande é a do navegador (Configurações > Tamanho da fonte), e não o zoom.
  for (const fontSize of [16, 32]) {
    test(`em 360 px, com a letra em ${fontSize} px, nada rola de lado`, async ({
      playwright,
      baseURL,
      launchOptions,
    }) => {
      const browser = await playwright.chromium.launch({
        ...launchOptions,
        args: [`--blink-settings=defaultFontSize=${fontSize}`],
      });
      const page = await browser.newPage({ baseURL, viewport: { width: 360, height: 800 } });
      const now = new Date();
      const start = new Date(now.getTime() - 600 * 60_000).toISOString();
      const ufs = ['AC', 'AL', 'CE', 'DF', 'ES', 'MA', 'PA', 'PB', 'PI', 'RJ', 'RN', 'RO', 'SC'];
      await page.route('**/data/incidents.json', (route) =>
        route.fulfill({
          json: {
            ...incidentsFixture(now),
            runs: ufs.map((uf) => ({
              id: `NFe:${uf}`,
              authorizer: 'SVRS',
              state: 'DOWN',
              start,
              end: null,
            })),
          },
        })
      );
      const record = `ocorrencia/#NFe-SVRS-${start.slice(0, 16).replace(/[-:]/g, '')}Z`;
      const paths = ['./', 'sefaz-ac/', 'svrs/', 'ocorrencias/', record, 'contingencia/'];
      for (const path of [...paths, 'disponibilidade/', 'nfse-nacional/', 'integracoes/']) {
        await page.goto(path);
        await page.waitForLoadState('networkidle');
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth
        );
        expect(overflow, `rolagem lateral em ${path}`).toBe(0);
      }
      await browser.close();
    });
  }
});

test('o filtro das ocorrências fica no endereço e abre igual pelo link', async ({ page }) => {
  await page.goto('ocorrencias/?uf=mt');
  const state = page.getByRole('combobox', { name: 'Estado' });
  await expect(state).toHaveText('Mato Grosso (MT)');
  await page.getByRole('combobox', { name: 'Documento' }).click();
  await page.getByRole('option', { name: 'CT-e' }).click();
  await expect(page).toHaveURL(/\?uf=mt&documento=CTe$/);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Documento' })).toHaveText('CT-e');
  await expect(state).toHaveText('Mato Grosso (MT)');
});

test('recarregar, ou sair do site e voltar, cai no mesmo ponto da página', async ({ page }) => {
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  await page.goto('sefaz-mt/');
  // Na hora, sem a animação da folha de estilo, como quem rola com o dedo.
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: 'instant' }));
  await expect.poll(scrollY).toBeGreaterThan(500);
  await page.reload();
  await expect.poll(scrollY).toBeGreaterThan(500);
  // Um arquivo do próprio servidor faz o papel da página de fora: é carga completa.
  await page.goto('openapi.json');
  await page.goBack();
  await expect.poll(scrollY).toBeGreaterThan(500);
});

test('sem o código da página, avisa e oferece recarregar', async ({ page }) => {
  await page.route('**/assets/UfPage-*.js', (route) => route.fulfill({ status: 404 }));
  await page.goto('sefaz-mt/');
  await expect(page.getByRole('alert')).toContainText('Não foi possível abrir esta página.');
  await page.unroute('**/assets/UfPage-*.js');
  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByRole('alert')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test.describe('Política de conteúdo', () => {
  // As páginas que nenhum outro teste abre; o fixture falha se a política bloquear algo.
  test('não bloqueia nada do próprio site', async ({ page }) => {
    for (const path of ['contingencia/', 'noticias/', 'bpe/', 'svrs/', '404.html']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
  });

  test('impede um script que não é do site', async ({ page, pageErrors }) => {
    await page.goto('./');
    const ran = await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.injected = true';
      document.body.append(script);
      return 'injected' in window;
    });
    expect(ran).toBe(false);
    await expect.poll(() => pageErrors.length).toBe(1);
    // O bloqueio é o esperado aqui, e não um erro da página.
    expect(pageErrors.splice(0)[0]?.message).toMatch(CSP_MESSAGE);
  });
});
