import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { IntegrationsPage } from '../src/pages/IntegrationsPage.js';
import { CodeBlock } from '../src/components/CodeBlock.js';

// A aba não busca dados; os fetches do cabeçalho nunca resolvem.
vi.stubGlobal(
  'fetch',
  vi.fn(() => new Promise(() => {}))
);

const SITE = `${window.location.origin}/`;
const API = 'https://w.example';

function renderPage() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <IntegrationsPage />
    </QueryClientProvider>
  );
}

const code = (label: string) => screen.getByLabelText(label, { selector: 'pre' }).textContent;

function choose(label: string, option: string) {
  fireEvent.click(screen.getByRole('combobox', { name: label }));
  fireEvent.click(screen.getByRole('option', { name: option }));
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('IntegrationsPage', () => {
  it('com a API ao vivo, mostra o selo, o MCP remoto e as rotas da API para SP', () => {
    vi.stubEnv('VITE_API_BASE_URL', `${API}/`);
    renderPage();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Leve o status da SEFAZ para o seu sistema'
    );
    expect(screen.getByRole('img', { name: 'Selo da SEFAZ-SP' })).toHaveAttribute(
      'src',
      `${API}/api/v1/badge/SP.svg`
    );
    expect(code('Selo em Markdown')).toBe(
      `[![SEFAZ-SP](${API}/api/v1/badge/SP.svg)](${SITE}sefaz-sp/)`
    );
    expect(code('Endereço do servidor MCP')).toBe(`${API}/mcp`);
    expect(code('Exemplo com curl')).toBe(`curl ${API}/api/v1/status`);
    expect(screen.queryByText(/sem a API ao vivo/i)).toBeNull();
  });

  it('o estado e o documento escolhidos valem para o selo, o quadro, o RSS e o CLI', () => {
    vi.stubEnv('VITE_API_BASE_URL', API);
    renderPage();
    choose('Estado dos exemplos', 'Mato Grosso (MT)');
    choose('Documento dos exemplos', 'NF-e');

    expect(screen.getByRole('img', { name: 'Selo da SEFAZ-MT' })).toHaveAttribute(
      'src',
      `${API}/api/v1/badge/nfe/MT.svg`
    );
    expect(code('Selo em HTML')).toContain(`<a href="${SITE}sefaz-mt/">`);
    expect(code('RSS da SEFAZ-MT')).toBe(`${SITE}sefaz-mt/feed.xml`);
    expect(code('RSS de todos os estados')).toBe(`${SITE}feed.xml`);
    expect(code('Comandos do CLI')).toContain('npx @monitor-sefaz/cli status MT');
    expect(screen.getByTitle('Prévia do quadro: Status da SEFAZ-MT')).toHaveAttribute(
      'src',
      expect.stringContaining('embed.html?uf=MT&doc=nfe')
    );
  });

  it('o selo e o quadro da NFS-e Nacional não dependem do estado', () => {
    vi.stubEnv('VITE_API_BASE_URL', API);
    renderPage();
    choose('Documento dos exemplos', 'NFS-e Nacional');
    expect(screen.getByRole('img', { name: 'Selo da NFS-e Nacional' })).toHaveAttribute(
      'src',
      `${API}/api/v1/badge/nfse.svg`
    );
    expect(code('Selo em Markdown')).toBe(
      `[![NFS-e Nacional](${API}/api/v1/badge/nfse.svg)](${SITE}nfse-nacional/)`
    );
    expect(code('Selo em HTML')).toContain(`<a href="${SITE}nfse-nacional/">`);
    expect(screen.getByTitle('Prévia do quadro: Status da NFS-e Nacional')).toHaveAttribute(
      'src',
      expect.stringMatching(/embed\.html\?doc=nfse$/)
    );
    expect(code('Quadro em HTML')).toContain('height="210"');
  });

  it('o tema escuro muda a prévia e o trecho do quadro', () => {
    renderPage();
    expect(code('Quadro em HTML')).not.toContain('tema=escuro');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Tema escuro' }));
    expect(code('Quadro em HTML')).toContain('&tema=escuro');
    expect(screen.getByTitle('Prévia do quadro: Status da SEFAZ-SP')).toHaveAttribute(
      'src',
      expect.stringContaining('tema=escuro')
    );
  });

  it('sem a API ao vivo, troca o selo e as rotas pelo aviso e mantém o MCP local', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    renderPage();
    expect(screen.queryByRole('img', { name: /Selo da SEFAZ/ })).toBeNull();
    expect(screen.getAllByText(/publicada sem a API ao vivo/)).toHaveLength(2);
    expect(screen.queryByLabelText('Endereço do servidor MCP', { selector: 'pre' })).toBeNull();
    expect(screen.queryByLabelText('Exemplo com curl', { selector: 'pre' })).toBeNull();
    expect(code('Configuração do servidor MCP local')).toContain('@monitor-sefaz/mcp');
    expect(code('Comandos do CLI')).toContain('status SP');
  });

  it('numa instalação própria, o RSS vem do site público, e o selo e a API são os dela', () => {
    vi.stubEnv('VITE_API_BASE_URL', '/');
    renderPage();
    // Ela não mede a NFS-e Nacional: o quadro ficaria sem dados.
    fireEvent.click(screen.getByRole('combobox', { name: 'Documento dos exemplos' }));
    expect(screen.queryByRole('option', { name: 'NFS-e Nacional' })).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: 'Todos os documentos' }));
    const pub = 'https://felipesauer.github.io/monitor-sefaz/';
    expect(code('RSS da SEFAZ-SP')).toBe(`${pub}sefaz-sp/feed.xml`);
    expect(code('RSS de todos os estados')).toBe(`${pub}feed.xml`);
    expect(screen.getByRole('link', { name: 'RSS das ocorrências' })).toHaveAttribute(
      'href',
      `${pub}feed.xml`
    );
    expect(
      screen
        .getAllByRole('link', { name: 'Ver no site público' })
        .map((a) => a.getAttribute('href'))
    ).toEqual([`${pub}integracoes/#rss`]);
    expect(screen.getByRole('img', { name: /Selo da SEFAZ/ })).toHaveAttribute(
      'src',
      `${SITE}api/v1/badge/SP.svg`
    );
    expect(code('Selo em Markdown')).toContain(`](${SITE}api/v1/badge/SP.svg)`);
    expect(screen.queryByLabelText('Endereço do servidor MCP', { selector: 'pre' })).toBeNull();
    expect(code('Exemplo com curl')).toBe(`curl ${SITE}api/v1/status`);
    expect(screen.queryByText(/sem a API ao vivo/)).toBeNull();
  });

  it('leva aos trechos pelo índice da página e lista os pacotes do npm', () => {
    renderPage();
    const nav = screen.getByRole('navigation', { name: 'Nesta página' });
    const anchors = within(nav)
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'));
    expect(anchors).toEqual([
      '#selo',
      '#quadro',
      '#rss',
      '#avisos',
      '#terminal',
      '#ia',
      '#api',
      '#npm',
    ]);
    for (const href of anchors) {
      expect(document.getElementById(href!.slice(1))).not.toBeNull();
    }
    const npm = screen.getByRole('region', { name: 'Pacotes no npm' });
    expect(within(npm).getAllByRole('link').length).toBeGreaterThan(0);
    for (const a of within(npm).getAllByRole('link')) {
      expect(a.getAttribute('href')).toMatch(
        /^https:\/\/www\.npmjs\.com\/package\/@monitor-sefaz\//
      );
    }
  });
});

describe('CodeBlock', () => {
  it('copia o texto original e mostra "Copiado" por 2 segundos', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<CodeBlock label="Comando" code={'linha 1\nlinha 2'} />);
    const button = screen.getByRole('button', { name: /Copiar\s*Comando/ });
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith('linha 1\nlinha 2');
    expect(button).toHaveTextContent('Copiado');
    act(() => vi.advanceTimersByTime(2000));
    expect(button).toHaveTextContent('Copiar');
    vi.unstubAllGlobals();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
  });

  it('sem a área de transferência, mostra o texto sem o botão', () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    render(<CodeBlock label="Comando" code="npx x" />);
    expect(screen.getByLabelText('Comando', { selector: 'pre' })).toHaveTextContent('npx x');
    expect(screen.queryByRole('button')).toBeNull();
    vi.unstubAllGlobals();
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {}))
    );
  });
});
