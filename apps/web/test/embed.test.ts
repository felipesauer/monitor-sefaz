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
    expect(html).toContain("'data/status.json'");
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

  it('marca o conteúdo como <main>, para o leitor de tela ir direto a ele', () => {
    const main = new DOMParser().parseFromString(html, 'text/html').querySelector('main');
    expect(main?.querySelector('h1')?.textContent).toBe('Status da SEFAZ');
    expect(main?.querySelector('#lista')).toBeTruthy();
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

describe('quadro com os documentos escolhidos', () => {
  const SERVICES = [
    { document: 'NFe', uf: 'MT', state: 'OPERATIONAL' },
    { document: 'CTe', uf: 'MT', state: 'DOWN' },
    { document: 'BPe', uf: 'MT', state: 'OPERATIONAL' },
  ];

  /** As linhas do quadro aberto com estes parâmetros. */
  async function rows(query: string): Promise<string[]> {
    vi.useFakeTimers({ now: Date.parse('2026-12-22T18:00:00Z') });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ generatedAt: '2026-12-22T18:00:00Z', services: SERVICES }))
    );
    window.history.replaceState(null, '', `/embed.html${query}`);
    const html = renderEmbed(SITE);
    document.body.innerHTML = /<body>([\s\S]*)<script>/.exec(html)![1]!;
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1]!)();
    await vi.advanceTimersByTimeAsync(0);
    return [...document.querySelectorAll('#lista li')].map((li) => li.textContent);
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('sem doc, ou com ele vazio, mostra todos os que têm leitura', async () => {
    const all = ['NF-eOperacional', 'CT-eIndisponível', 'BP-eOperacional'];
    expect(await rows('?uf=MT')).toEqual(all);
    expect(await rows('?uf=MT&doc=')).toEqual(all);
  });

  it('com doc, mostra só os pedidos, em qualquer caixa e com ou sem hífen', async () => {
    expect(await rows('?uf=MT&doc=nfe')).toEqual(['NF-eOperacional']);
    expect(await rows('?uf=MT&doc=CT-e,%20NFe')).toEqual(['NF-eOperacional', 'CT-eIndisponível']);
  });

  it('o documento pedido que não foi lido aparece como sem leitura', async () => {
    expect(await rows('?uf=MT&doc=nfe,nf3e')).toEqual(['NF-eOperacional', 'NF3eSem leitura']);
  });

  it('um documento que não existe vira uma mensagem, e não uma lista vazia', async () => {
    expect(await rows('?uf=MT&doc=nfe,rps')).toEqual([
      'Documento desconhecido: rps. Use, por exemplo, ?uf=MT&doc=nfe,cte.',
    ]);
  });
});

describe('quadro da NFS-e Nacional', () => {
  const NOW = Date.parse('2026-12-22T18:00:00Z');
  const SERVICES = [
    { environment: 'producao', name: 'Sefin Nacional', status: 'offline' },
    { environment: 'producao', name: 'ADN (Ambiente de Dados Nacional)', status: 'online' },
    { environment: 'producao-restrita', name: 'Sefin Nacional', status: 'slow' },
  ];

  async function open(query: string, services: object[] = SERVICES, ageMs = 0) {
    vi.useFakeTimers({ now: NOW });
    const fetched = vi.fn(async (_url: string) =>
      Response.json({ measuredAt: new Date(NOW - ageMs).toISOString(), services })
    );
    vi.stubGlobal('fetch', fetched);
    window.history.replaceState(null, '', `/embed.html${query}`);
    const html = renderEmbed(SITE);
    document.body.innerHTML = /<body>([\s\S]*)<script>/.exec(html)![1]!;
    new Function(/<script>([\s\S]*)<\/script>/.exec(html)![1]!)();
    await vi.advanceTimersByTimeAsync(0);
    const rows = [...document.querySelectorAll('#lista li')].map((li) => li.textContent);
    return { rows, url: fetched.mock.calls[0]?.[0] };
  }

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    window.history.replaceState(null, '', '/');
  });

  it('mostra as APIs de produção, sem pedir a UF, e leva à página dela', async () => {
    const { rows, url } = await open('?doc=NFS-e');
    expect(rows).toEqual(['Sefin NacionalFora do ar', 'ADNNo ar']);
    expect(url).toBe('data/nfse.json');
    expect(document.getElementById('titulo')!.textContent).toBe('NFS-e Nacional');
    expect(document.getElementById('hora')!.textContent).toBe('Atualizado às 15:00 (Brasília)');
    expect(document.getElementById('link')).toHaveAttribute('href', `${SITE}nfse-nacional/`);
  });

  it('a API sem leitura não passa pela última leitura, e a medição velha tem aviso', async () => {
    const { rows } = await open('?doc=nfse', [{ ...SERVICES[1], unread: true }], 2 * 3_600_000);
    expect(rows).toEqual(['ADNSem leitura']);
    expect(document.getElementById('aviso')!.hidden).toBe(false);
    expect((await open('?doc=nfse', [])).rows).toEqual(['Sem leitura da NFS-e Nacional.']);
  });

  it('junto com outro documento, diz como pedir', async () => {
    expect((await open('?uf=MT&doc=nfe,nfse')).rows).toEqual([
      'A NFS-e Nacional tem um quadro só dela: use ?doc=nfse.',
    ]);
  });
});
