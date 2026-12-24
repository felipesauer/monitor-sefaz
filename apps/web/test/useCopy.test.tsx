import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CodeBlock } from '../src/components/CodeBlock.js';
import { CopyLinkButton } from '../src/components/CopyLinkButton.js';

const writeText = vi.fn();
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const setClipboard = (value: unknown) =>
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value });

const click = () =>
  act(async () => {
    fireEvent.click(screen.getByRole('button'));
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe.each([
  ['CodeBlock', <CodeBlock key="c" label="Comando" code="npx x" />, 'Copiar', 'Copiado'],
  ['CopyLinkButton', <CopyLinkButton key="l" />, 'Copiar link', 'Link copiado'],
])('%s', (_name, element, idle, copied) => {
  beforeEach(() => {
    vi.useFakeTimers();
    writeText.mockReset().mockResolvedValue(undefined);
    setClipboard({ writeText });
    render(element);
  });
  afterEach(() => {
    vi.useRealTimers();
    if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard);
    else Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('avisa quando o navegador não deixa copiar', async () => {
    writeText.mockRejectedValue(new DOMException('negado', 'NotAllowedError'));
    await click();
    expect(screen.getByRole('button')).toHaveTextContent('Não deu para copiar');
    wait(2000);
    expect(screen.getByRole('button')).toHaveTextContent(idle);
  });

  it('conta os 2 segundos a partir do último clique', async () => {
    await click();
    wait(1500);
    await click();
    wait(1500);
    expect(screen.getByRole('button')).toHaveTextContent(copied);
    wait(500);
    expect(screen.getByRole('button')).not.toHaveTextContent(copied);
  });
});

it('sem a área de transferência, o botão de copiar o link some', () => {
  setClipboard(undefined);
  render(<CopyLinkButton />);
  expect(screen.queryByRole('button')).toBeNull();
});
