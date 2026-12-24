import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const push = vi.hoisted(() => ({
  pushSupported: vi.fn(() => true),
  loadPushConfig: vi.fn(() =>
    Promise.resolve({ apiBase: 'https://api', publicKey: 'k', base: '/' })
  ),
  currentSubscription: vi.fn((): Promise<PushSubscription | null> => Promise.resolve(null)),
  storedUfs: vi.fn(() => [] as string[]),
  enablePush: vi.fn(() => Promise.resolve(['MT'])),
  disablePush: vi.fn(() => Promise.resolve([] as string[])),
  PushLimitError: class extends Error {},
  PushStorageError: class extends Error {},
}));
vi.mock('../src/lib/push.js', () => push);

import { PushToggle } from '../src/components/PushToggle.js';

function setPermission(value: NotificationPermission) {
  vi.stubGlobal('Notification', { permission: value, requestPermission: vi.fn() });
}

describe('PushToggle', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    push.pushSupported.mockReturnValue(true);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('mostra o botão de ativar quando os avisos estão desligados', async () => {
    setPermission('default');
    render(<PushToggle uf="MT" />);
    expect(await screen.findByRole('button', { name: /Ativar avisos/ })).toBeEnabled();
    expect(screen.getByText('Desligado')).toBeInTheDocument();
  });

  it('mantém o botão quando a pessoa fecha o pedido do navegador sem responder', async () => {
    setPermission('default');
    push.enablePush.mockRejectedValueOnce(new Error('permissão negada'));
    render(<PushToggle uf="MT" />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar avisos/ }));
    await waitFor(() => expect(screen.getByText(/não recebeu sua resposta/)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Ativar avisos/ })).toBeEnabled();
  });

  it('com as notificações bloqueadas, o botão continua e permite verificar de novo', async () => {
    setPermission('default');
    push.enablePush.mockImplementationOnce(() => {
      setPermission('denied');
      return Promise.reject(new Error('permissão negada'));
    });
    render(<PushToggle uf="MT" />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar avisos/ }));
    const recheck = await screen.findByRole('button', { name: /Verificar de novo/ });
    expect(screen.getByText('Bloqueado')).toBeInTheDocument();

    setPermission('granted');
    fireEvent.click(recheck);
    expect(await screen.findByRole('button', { name: /Ativar avisos/ })).toBeInTheDocument();
  });

  it('mostra Ligado e o botão de desligar quando a UF já tem aviso', async () => {
    setPermission('granted');
    push.currentSubscription.mockResolvedValueOnce({} as PushSubscription);
    push.storedUfs.mockReturnValue(['MT']);
    render(<PushToggle uf="MT" />);
    expect(await screen.findByRole('button', { name: /Desligar avisos/ })).toBeInTheDocument();
    expect(screen.getByText('Ligado')).toBeInTheDocument();
    push.storedUfs.mockReturnValue([]);
  });

  it('sem Web Push no navegador, explica e deixa o botão desativado', async () => {
    push.pushSupported.mockReturnValue(false);
    render(<PushToggle uf="MT" />);
    expect(await screen.findByText('Indisponível')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Ativar avisos/ })).toBeDisabled();
  });

  it('com o limite do dia atingido, diz o motivo em vez de um erro genérico', async () => {
    setPermission('granted');
    push.enablePush.mockRejectedValueOnce(
      new push.PushLimitError('limite de hoje atingido; tente amanhã')
    );
    render(<PushToggle uf="MT" />);
    fireEvent.click(await screen.findByRole('button', { name: /Ativar avisos/ }));
    expect(await screen.findByText(/limite de hoje atingido; tente amanhã\./)).toBeVisible();
    expect(document.body).not.toHaveTextContent('em instantes');
  });

  it('com o serviço de avisos fora do ar, não culpa o navegador e deixa tentar de novo', async () => {
    setPermission('default');
    push.loadPushConfig.mockRejectedValueOnce(new Error('HTTP 503'));
    render(<PushToggle uf="MT" />);
    expect(await screen.findByText(/O serviço de avisos do monitor não respondeu/)).toBeVisible();
    expect(document.body).not.toHaveTextContent('Este navegador não recebe avisos');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('button', { name: /Ativar avisos/ })).toBeEnabled();
    expect(push.loadPushConfig).toHaveBeenCalledTimes(2);
  });

  it('numa instalação sem o serviço de avisos, diz isso e não culpa o navegador', async () => {
    push.loadPushConfig.mockResolvedValueOnce(null as never);
    render(<PushToggle uf="MT" />);
    expect(await screen.findByText(/Esta instalação do monitor não envia avisos/)).toBeVisible();
    expect(screen.getByRole('button', { name: /Ativar avisos/ })).toBeDisabled();
  });

  it('também serve à NFS-e Nacional, com a chave NFSE e o texto dela', async () => {
    setPermission('default');
    render(
      <PushToggle topic="NFSE" of="da NFS-e Nacional" when="a NFS-e Nacional cair ou voltar" />
    );
    fireEvent.click(await screen.findByRole('button', { name: /Ativar avisos/ }));
    await waitFor(() => expect(push.enablePush).toHaveBeenCalledWith(expect.anything(), 'NFSE'));
    expect(
      await screen.findByText(/Quando a NFS-e Nacional cair ou voltar, você recebe um aviso/)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('region', { name: 'Avisos da NFS-e Nacional no navegador' })
    ).toBeTruthy();
  });

  it('também serve às Notas Técnicas, com a chave NT e o texto delas', async () => {
    setPermission('default');
    render(<PushToggle topic="NT" of="de Nota Técnica nova" when="sair uma Nota Técnica nova" />);
    expect(await screen.findByText(/quando sair uma Nota Técnica nova/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ativar avisos/ }));
    await waitFor(() => expect(push.enablePush).toHaveBeenCalledWith(expect.anything(), 'NT'));
    expect(
      screen.getByRole('region', { name: 'Avisos de Nota Técnica nova no navegador' })
    ).toBeTruthy();
  });
});
