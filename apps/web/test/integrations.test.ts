// @vitest-environment node
// Lê o docker-compose.yml do disco: o URL do jsdom não serve para o fs.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import {
  MCP_LOCAL_CONFIG,
  SELF_HOST_ALERTS,
  badgeHtml,
  badgeMarkdown,
  badgeUrl,
  cliSnippet,
  embedSnippet,
  feedUrl,
  mcpUrl,
  workerBase,
} from '../src/lib/integrations.js';
import { parseBadgePath } from '../../worker/src/badge.js';

const api = 'https://monitor.exemplo.dev';
const site = 'https://exemplo.com.br/monitor-sefaz/';

describe('trechos da aba de integrações', () => {
  it('aceita o endereço do Worker com ou sem barra e some sem ele', () => {
    expect(workerBase(' https://monitor.exemplo.dev/ ')).toBe(api);
    expect(workerBase('')).toBeNull();
    expect(workerBase(undefined)).toBeNull();
  });

  it('monta selos que o Worker entende', () => {
    for (const url of [badgeUrl(api, 'SP'), badgeUrl(api, 'MT', 'NFCe')]) {
      expect(typeof parseBadgePath(new URL(url).pathname)).toBe('object');
      expect(parseBadgePath(new URL(url).pathname)).not.toBeNull();
    }
    expect(badgeUrl(api, 'MT', 'NFCe')).toBe(`${api}/api/v1/badge/nfce/MT.svg`);
  });

  it('liga o selo à página do estado', () => {
    expect(badgeMarkdown(api, site, 'SP')).toBe(
      `[![SEFAZ-SP](${api}/api/v1/badge/SP.svg)](${site}sefaz-sp/)`
    );
    expect(badgeHtml(api, site, 'MT', 'NFe')).toContain(`href="${site}sefaz-mt/"`);
    expect(badgeHtml(api, site, 'MT', 'NFe')).toContain('alt="NF-e MT"');
  });

  it('aponta o quadro, o RSS e o MCP para os caminhos publicados', () => {
    expect(embedSnippet(site, 'RS', false)).toContain(`src="${site}embed.html?uf=RS"`);
    expect(embedSnippet(site, 'RS', true)).toContain('?uf=RS&tema=escuro');
    expect(feedUrl(site)).toBe(`${site}feed.xml`);
    expect(feedUrl(site, 'BA')).toBe(`${site}sefaz-ba/feed.xml`);
    expect(mcpUrl(api)).toBe(`${api}/mcp`);
  });

  it('usa a UF escolhida nos comandos e um JSON válido no MCP local', () => {
    expect(
      cliSnippet('PR')
        .split('\n')
        .every((line) => line.includes(' PR'))
    ).toBe(true);
    expect(JSON.parse(MCP_LOCAL_CONFIG).mcpServers['monitor-sefaz'].args).toEqual([
      '-y',
      '@monitor-sefaz/mcp',
    ]);
  });

  it('só pede no .env variáveis de aviso que o docker compose passa ao contêiner', () => {
    const compose = readFileSync(new URL('../../../docker-compose.yml', import.meta.url), 'utf8');
    const vars = SELF_HOST_ALERTS.match(/^NOTIFY_[A-Z_]+/gm) ?? [];

    expect(vars).toEqual([
      'NOTIFY_TEAMS_WEBHOOK_URL',
      'NOTIFY_GOOGLE_CHAT_WEBHOOK_URL',
      'NOTIFY_NTFY_URL',
      'NOTIFY_EVENTS',
      'NOTIFY_UFS',
      'NOTIFY_DOCUMENTS',
    ]);
    for (const name of vars) {
      expect(compose).toContain(`${name}: \${${name}:-}`);
    }
    expect(SELF_HOST_ALERTS).toContain('docker compose up -d');
  });
});
