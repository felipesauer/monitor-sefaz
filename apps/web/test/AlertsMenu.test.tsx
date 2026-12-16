import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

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

  it('abre o painel, escolhe o estado e mostra o botão de ativar daquele estado', async () => {
    render(<AlertsMenu />);
    const button = screen.getByRole('button', { name: 'Receber alertas' });
    expect(button).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Receber alertas' });
    expect(dialog).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Ativar avisos/ })).toBeNull();

    fireEvent.click(screen.getByRole('combobox', { name: 'Assunto' }));
    fireEvent.click(screen.getByRole('option', { name: 'Mato Grosso (MT)' }));
    expect(await screen.findByRole('button', { name: /Ativar avisos/ })).toBeEnabled();
    expect(
      screen.getByText(/quando a SEFAZ-MT cair, voltar ou entrar em contingência/)
    ).toBeInTheDocument();
  });

  it('oferece a NFS-e Nacional na mesma lista', async () => {
    render(<AlertsMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Receber alertas' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Assunto' }));
    fireEvent.click(screen.getByRole('option', { name: 'NFS-e Nacional (Sefin e ADN)' }));
    expect(await screen.findByText(/quando a NFS-e Nacional cair ou voltar/)).toBeInTheDocument();
  });

  it('oferece as Notas Técnicas novas na mesma lista', async () => {
    render(<AlertsMenu />);
    fireEvent.click(screen.getByRole('button', { name: 'Receber alertas' }));
    fireEvent.click(screen.getByRole('combobox', { name: 'Assunto' }));
    fireEvent.click(
      screen.getByRole('option', { name: 'Notas Técnicas novas (NF-e, CT-e e outros)' })
    );
    expect(await screen.findByText(/quando sair uma Nota Técnica nova/)).toBeInTheDocument();
  });

  it('com avisos ligados, marca o botão e abre no primeiro estado ligado', async () => {
    push.storedUfs.mockReturnValue(['SP', 'NFSE', 'NT']);
    render(<AlertsMenu />);
    const button = await screen.findByRole('button', {
      name: 'Receber alertas (avisos ligados neste navegador)',
    });
    fireEvent.click(button);
    expect(screen.getByRole('combobox', { name: 'Assunto' })).toHaveTextContent('São Paulo (SP)');
    expect(
      screen.getByText('Ligados neste navegador: SP, NFS-e Nacional, Notas Técnicas novas.')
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
