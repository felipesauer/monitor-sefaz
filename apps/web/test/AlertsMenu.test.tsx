import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = vi.hoisted(() => ({
  PUSH_CHANGE_EVENT: 'monitor-sefaz:avisos',
  pushSupported: vi.fn(() => true),
  loadPushConfig: vi.fn(() =>
    Promise.resolve({ apiBase: 'https://api', publicKey: 'k', base: '/' })
  ),
  currentSubscription: vi.fn(() => Promise.resolve(null)),
  storedUfs: vi.fn(() => [] as string[]),
  enablePush: vi.fn(() => Promise.resolve(['MT'])),
  disablePush: vi.fn(() => Promise.resolve([] as string[])),
}));
vi.mock('../src/lib/push.js', () => push);

import { AlertsMenu } from '../src/components/AlertsMenu.js';

describe('AlertsMenu', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    push.storedUfs.mockReturnValue([]);
    vi.stubGlobal('Notification', { permission: 'default', requestPermission: vi.fn() });
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Receber alertas' }));
  const pick = (name: RegExp | string) => fireEvent.click(screen.getByRole('button', { name }));

  it('abre o painel e pede a escolha antes de mostrar qualquer aviso', () => {
    render(<AlertsMenu />);
    const button = screen.getByRole('button', { name: 'Receber alertas' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    open();
    expect(screen.getByRole('dialog', { name: 'Receber alertas' })).toHaveFocus();
    expect(screen.getByText(/Marque ao menos um estado/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Comando do Slack/)).toBeNull();
  });

  it('estado no navegador: mostra o botão de ativar daquele estado', async () => {
    render(<AlertsMenu />);
    open();
    pick('Mato Grosso (MT)');
    pick('Neste navegador');
    // O botão nasce desabilitado, enquanto o painel confere o navegador e o Worker.
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Ativar avisos/ })).toBeEnabled()
    );
    expect(
      screen.getByText(/quando a SEFAZ-MT cair, voltar ou entrar em contingência/)
    ).toBeInTheDocument();
  });

  it('BP-e no Slack: um comando por assunto, e um só quando todos estão marcados', () => {
    render(<AlertsMenu />);
    open();
    pick(/^BP-e/);
    pick(/^Entrada em produção/);
    pick(/^Reforma tributária/);
    expect(screen.getAllByLabelText(/^Comando do Slack/).map((el) => el.textContent)).toEqual([
      `/feed subscribe ${window.location.origin}/bpe/producao.xml`,
      `/feed subscribe ${window.location.origin}/bpe/reforma.xml`,
    ]);

    pick('Marcar todos');
    expect(screen.getByLabelText('Comando do Slack: Tudo do BP-e')).toHaveTextContent(
      `/feed subscribe ${window.location.origin}/bpe/feed.xml`
    );
  });

  it('BP-e no navegador: diz quais assuntos só chegam pelo Slack', async () => {
    render(<AlertsMenu />);
    open();
    pick(/^BP-e/);
    pick(/^Falhas na SEFAZ/);
    pick(/^Reforma tributária/);
    pick('Neste navegador');
    expect(
      await screen.findByText(/quando o BP-e cair ou voltar em algum estado/)
    ).toBeInTheDocument();
    expect(screen.getByText('Reforma tributária: só no Slack, por enquanto.')).toBeInTheDocument();
  });

  it.each([
    [/^NFS-e Nacional/, /quando a NFS-e Nacional cair ou voltar/],
    [/^Notas Técnicas/, /quando sair uma Nota Técnica nova/],
  ])('tema de um assunto só já vem marcado: %s', async (theme, text) => {
    render(<AlertsMenu />);
    open();
    pick(theme);
    pick('Neste navegador');
    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it('com avisos ligados, marca o botão e abre no tema deles', async () => {
    push.storedUfs.mockReturnValue(['SP', 'NFSE', 'NT', 'BPE']);
    render(<AlertsMenu />);
    const button = await screen.findByRole('button', {
      name: 'Receber alertas (avisos ligados neste navegador)',
    });
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'São Paulo (SP)' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.getByText(
        'Ligados neste navegador: SP, Quedas da Sefin e do ADN, Notas Técnicas novas, BP-e: Falhas na SEFAZ.'
      )
    ).toBeInTheDocument();
  });

  it('atualiza a marca quando um aviso é ligado com o painel aberto', async () => {
    render(<AlertsMenu />);
    push.storedUfs.mockReturnValue(['MT']);
    window.dispatchEvent(new Event(push.PUSH_CHANGE_EVENT));
    expect(
      await screen.findByRole('button', {
        name: 'Receber alertas (avisos ligados neste navegador)',
      })
    ).toBeInTheDocument();
  });

  it('fecha no Esc e devolve o foco ao botão', () => {
    render(<AlertsMenu />);
    const button = screen.getByRole('button', { name: 'Receber alertas' });
    fireEvent.click(button);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });

  it('fecha ao clicar fora', () => {
    render(<AlertsMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Receber alertas' }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
