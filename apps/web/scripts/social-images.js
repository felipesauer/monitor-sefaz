/**
 * Gera as imagens de compartilhamento com o visual do site: a capa do README e a
 * social preview do repositório (docs/social-preview.png, 1280×640) e a imagem de
 * Open Graph do site (public/og-image.png, 1200×630).
 *
 * Os números vêm do catalog, carregado pelo Vite como no update-readme.js. O mapa
 * vem do site publicado, porque o componente só o desenha no navegador: todos os
 * estados são pintados de operacional. Precisa de rede, do Chromium do Playwright
 * (`pnpm --filter @monitor-sefaz/web exec playwright install chromium`) e, para o
 * texto corrido, da fonte Inter instalada na máquina, a mesma que o site pede.
 *
 *     pnpm --filter @monitor-sefaz/web social-images
 *
 * O Chromium grava PNG em cores cheias (~220 KB). As imagens do repositório foram
 * reduzidas a 256 cores, sem pontilhado (~80 KB), sem diferença visível; qualquer
 * quantizador serve (pngquant, ou o Pillow com quantize(256)).
 *
 * A social preview do GitHub não tem API: depois de gerar, suba o
 * docs/social-preview.png em Settings > General > Social preview.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const web = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const SITE = 'https://felipesauer.github.io/monitor-sefaz/';
const TARGETS = [
  { path: web('../../docs/social-preview.png'), width: 1280, height: 640 },
  { path: web('public/og-image.png'), width: 1200, height: 630 },
];

const font = (file) =>
  `data:font/woff2;base64,${readFileSync(web(`public/fonts/${file}`)).toString('base64')}`;

/** Serviços de produção, documentos e UFs do catalog, e o rótulo de cada documento. */
async function catalogNumbers() {
  const server = await createServer({
    root: web(''),
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, ws: false },
  });
  try {
    const { Catalog, Environment } = await server.ssrLoadModule('@monitor-sefaz/catalog');
    const { DOC_LABEL } = await server.ssrLoadModule('/src/lib/labels.ts');
    const services = new Catalog().listAll(Environment.Production);
    const documents = [...new Set(services.map((s) => s.document))];
    return {
      services: services.length,
      ufs: new Set(services.map((s) => s.uf)).size,
      documents: documents.map((d) => DOC_LABEL[d] ?? d),
    };
  } finally {
    await server.close();
  }
}

/** O mapa do site publicado, com todos os estados no ar. */
async function liveMap(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(SITE, { waitUntil: 'networkidle' });
  const selector = 'svg[aria-label="Mapa de disponibilidade por estado"]';
  await page.waitForSelector(`${selector} path`);
  const svg = await page.$eval(selector, (el) => el.outerHTML);
  await page.close();
  return svg;
}

function html({ width: w, height: h }, numbers, map, logo) {
  const pad = Math.round(h * 0.1);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><style>
@font-face { font-family: 'Space Grotesk'; src: url('${font('space-grotesk-latin.woff2')}') format('woff2'); font-weight: 300 700; }
@font-face { font-family: 'JetBrains Mono'; src: url('${font('jetbrains-mono-latin.woff2')}') format('woff2'); font-weight: 100 800; }
:root {
  --ok: oklch(0.68 0.18 152); --surface: oklch(1 0 0); --text: oklch(0.2 0.03 265);
  --text-dim: oklch(0.5 0.03 265); --err: oklch(0.6 0.02 260);
  --hero-bg: oklch(0.2 0.03 265); --hero-text: oklch(0.99 0 0); --hero-dim: oklch(0.8 0.02 265);
  --brand-pulse: oklch(0.8 0.18 150); --indigo: oklch(0.72 0.14 277);
}
* { box-sizing: border-box; margin: 0; }
body { width: ${w}px; height: ${h}px; overflow: hidden; font-family: 'Inter', sans-serif;
  -webkit-font-smoothing: antialiased; color: var(--hero-text);
  background:
    radial-gradient(circle at 1px 1px, oklch(1 0 0 / 0.06) 1px, transparent 0) 0 0 / 28px 28px,
    radial-gradient(120% 90% at 85% 10%, oklch(0.32 0.09 277 / 0.55), transparent 60%),
    var(--hero-bg);
  display: grid; grid-template-columns: 1fr ${Math.round(w * 0.39)}px; gap: ${Math.round(w * 0.04)}px;
  padding: ${pad}px ${Math.round(w * 0.055)}px; align-items: center; }
.left { display: flex; flex-direction: column; gap: 22px; }
.brand { display: flex; align-items: center; gap: 14px; font-size: 19px; font-weight: 600; color: var(--hero-dim); }
.brand svg { width: 52px; height: 52px; border-radius: 13px; box-shadow: 0 0 0 1px oklch(1 0 0 / 0.12); }
.brand b { color: var(--brand-pulse); font-weight: 600; }
h1 { font-family: 'Space Grotesk', sans-serif; font-weight: 700; font-size: 82px; line-height: 1; letter-spacing: -0.02em; }
.lead { font-size: 25px; line-height: 1.4; color: var(--hero-dim); max-width: 560px; }
.stats { display: flex; border-top: 1px solid oklch(1 0 0 / 0.12); padding-top: 18px; margin-top: 4px; }
.stat { padding-right: 30px; margin-right: 30px; border-right: 1px solid oklch(1 0 0 / 0.12); }
.stat:last-child { border-right: 0; }
.stat span { display: block; font-size: 15px; color: var(--hero-dim); margin-bottom: 4px; }
.stat strong { font-family: 'JetBrains Mono', monospace; font-weight: 700; font-size: 40px; letter-spacing: -0.02em; }
.docs { font-size: 18px; color: var(--hero-dim); letter-spacing: 0.01em; }
.sources { font-size: 20px; color: var(--hero-dim); }
.sources b { color: var(--indigo); font-weight: 600; }
.url { font-size: 22px; font-weight: 700; }
.card { background: var(--surface); color: var(--text); border-radius: 22px; padding: 22px 22px 14px;
  box-shadow: 0 24px 60px oklch(0 0 0 / 0.35); display: flex; flex-direction: column; gap: 10px; }
.pill { display: flex; align-items: center; gap: 12px; border-radius: 14px; padding: 12px 16px;
  background: color-mix(in srgb, var(--ok) 12%, white); border: 1px solid color-mix(in srgb, var(--ok) 35%, white); }
.pill .ok { width: 30px; height: 30px; border-radius: 50%; background: var(--ok); display: grid; place-items: center; flex: none; }
.pill strong { font-family: 'Space Grotesk', sans-serif; font-size: 21px; display: block; }
.pill small { font-size: 14px; color: var(--text-dim); }
.map svg { display: block; height: ${h - 2 * pad - 120}px; width: auto; max-width: 100%; margin: 0 auto; }
.map svg path { fill: color-mix(in srgb, var(--ok) 45%, transparent) !important; stroke: var(--surface) !important; stroke-width: 0.8 !important; }
.map svg circle { fill: var(--ok) !important; }
.map svg text { fill: var(--text); font-family: 'Inter', sans-serif; font-weight: 700; }
</style></head><body>
<div class="left">
  <div class="brand">${logo}<span><b>Open source</b> · MIT</span></div>
  <h1>Monitor SEFAZ</h1>
  <p class="lead">Status ao vivo dos webservices da SEFAZ para os documentos fiscais eletrônicos.</p>
  <div class="stats">
    <div class="stat"><span>Serviços</span><strong>${numbers.services}</strong></div>
    <div class="stat"><span>Documentos</span><strong>${numbers.documents.length}</strong></div>
    <div class="stat"><span>Estados</span><strong>${numbers.ufs}</strong></div>
  </div>
  <p class="docs">${numbers.documents.join(' · ')}</p>
  <p class="sources">Fontes oficiais: <b>SVRS, Receita e SEFAZ estaduais</b></p>
  <p class="url">felipesauer.github.io/monitor-sefaz</p>
</div>
<div class="card">
  <div class="pill"><span class="ok"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>
    <span><strong>Todos os serviços operando</strong><small>Leituras a cada 5 minutos nas ${numbers.ufs} UFs</small></span></div>
  <div class="map">${map}</div>
</div>
</body></html>`;
}

const numbers = await catalogNumbers();
const logo = readFileSync(web('public/favicon.svg'), 'utf8');
const browser = await chromium.launch();
try {
  const map = await liveMap(browser);
  for (const target of TARGETS) {
    const page = await browser.newPage({
      viewport: { width: target.width, height: target.height },
    });
    await page.setContent(html(target, numbers, map, logo), { waitUntil: 'load' });
    await page.evaluate('document.fonts.ready');
    await page.screenshot({ path: target.path });
    await page.close();
    console.log(`${target.path}: ${target.width}×${target.height}`);
  }
} finally {
  await browser.close();
}
