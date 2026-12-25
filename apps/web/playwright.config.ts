import { defineConfig, devices } from '@playwright/test';

/**
 * Testes no navegador (Playwright) sobre o site já buildado: `pnpm build` antes,
 * depois `pnpm e2e`. Sobe o `vite preview` com o `dist/` e roda no Chromium (computador e
 * celular), no Firefox e no WebKit, o motor do Safari. Um navegador só: `--project=firefox`.
 * O CI roda isso no workflow `e2e.yml`, com um job para cada motor.
 */
const PORT = 4173;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}/`,
    locale: 'pt-BR',
    timezoneId: 'America/Sao_Paulo',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'computador', use: { ...devices['Desktop Chrome'] } },
    { name: 'celular', use: { ...devices['Pixel 7'] } },
    // A conferência do axe lê o HTML e as cores, que não mudam de um motor para outro.
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testIgnore: /accessibility/ },
    { name: 'iphone', use: { ...devices['iPhone 15'] }, testIgnore: /accessibility/ },
  ],
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
