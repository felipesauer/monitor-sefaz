import { describe, expect, it } from 'vitest';
import { EMBED_PATH, renderEmbed } from '../src/lib/embed.js';

const SITE = 'https://exemplo.com.br/monitor/';

describe('renderEmbed', () => {
  const html = renderEmbed(SITE);

  it('é uma página sozinha, fora dos buscadores, no caminho embed.html', () => {
    expect(EMBED_PATH).toBe('embed.html');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<meta name="robots" content="noindex" />');
  });

  it('lê o status publicado, relativo ao site, e se atualiza a cada 5 minutos', () => {
    expect(html).toContain("fetch('data/status.json'");
    expect(html).toContain('setInterval(load, 5 * 60 * 1000)');
  });

  it('leva as UFs, os documentos e os rótulos dos estados', () => {
    const config = /var cfg = (\{.*\});/.exec(html)?.[1];
    expect(config).toBeDefined();
    const cfg = JSON.parse(config!) as {
      ufs: string[];
      documents: { id: string; label: string }[];
      states: Record<string, { label: string }>;
      siteUrl: string;
    };
    expect(cfg.ufs).toHaveLength(27);
    expect(cfg.documents[0]).toEqual({ id: 'NFe', label: 'NF-e' });
    expect(cfg.states.DOWN?.label).toBe('Indisponível');
    expect(cfg.siteUrl).toBe(SITE);
  });

  it('não põe dado da coleta como HTML', () => {
    expect(html).not.toContain('innerHTML');
    expect(html).toContain('textContent');
  });
});
