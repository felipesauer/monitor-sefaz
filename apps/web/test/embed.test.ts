import { afterEach, describe, expect, it, vi } from 'vitest';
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

describe('quadro com a leitura velha', () => {
  const NOW = Date.parse('2026-12-22T18:00:00Z');

  /** Monta o quadro no jsdom e roda o script dele com `status.json` lido há `ageMs`. */
  async function open(ageMs: number): Promise<{ warning: HTMLElement; time: string }> {
    vi.useFakeTimers({ now: NOW });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          generatedAt: new Date(NOW - ageMs).toISOString(),
          services: [{ document: 'NFe', uf: 'MT', state: 'OPERATIONAL' }],
        })
      )
    );
    window.history.replaceState(null, '', '/embed.html?uf=MT');
    const html = renderEmbed(SITE);
    document.body.innerHTML = /<body>([\s\S]*)<script>/.exec(html)![1]!;
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1]!)();
    await vi.advanceTimersByTimeAsync(0);
    return {
      warning: document.getElementById('aviso')!,
      time: document.getElementById('hora')!.textContent,
    };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('avisa e põe a data quando a leitura é de dias atrás', async () => {
    const { warning, time } = await open(42 * 86_400_000);
    expect(warning.hidden).toBe(false);
    expect(warning).toHaveTextContent('Dados desatualizados');
    expect(time).toBe('Atualizado em 10/11/2026 às 15:00 (Brasília)');
    expect(document.getElementById('lista')).toHaveTextContent('NF-eOperacional');
  });

  it('com leitura de hoje e recente, mostra só a hora e nenhum aviso', async () => {
    const { warning, time } = await open(3 * 60_000);
    expect(warning.hidden).toBe(true);
    expect(time).toBe('Atualizado às 14:57 (Brasília)');
  });

  it('a partir de 30 minutos, avisa', async () => {
    expect((await open(30 * 60_000)).warning.hidden).toBe(false);
  });
});
