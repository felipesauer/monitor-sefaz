import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { takeOverScroll } from '../src/lib/navigation.js';

describe('takeOverScroll', () => {
  const scrollTo = vi.fn();
  let undo = (): void => {};
  const at = (y: number) => vi.stubGlobal('scrollY', y);

  beforeEach(() => {
    vi.stubGlobal('scrollTo', scrollTo);
    // O jsdom não tem: o valor começa como o do navegador.
    Object.defineProperty(window.history, 'scrollRestoration', {
      value: 'auto',
      writable: true,
      configurable: true,
    });
    window.history.replaceState(null, '');
  });

  afterEach(() => {
    undo();
    scrollTo.mockReset();
    vi.unstubAllGlobals();
    Reflect.deleteProperty(window.history, 'scrollRestoration');
    window.history.replaceState(null, '');
  });

  it('ao sair, guarda o ponto da página e devolve a rolagem ao navegador', () => {
    undo = takeOverScroll();
    expect(window.history.scrollRestoration).toBe('manual');
    at(600);
    window.dispatchEvent(new Event('pagehide'));
    expect(window.history.state).toEqual({ scrollY: 600 });
    expect(window.history.scrollRestoration).toBe('auto');
  });

  it('se o navegador não rolou ao recarregar, volta ao ponto guardado, sem animação', () => {
    window.history.replaceState({ scrollY: 600 }, '');
    at(0);
    undo = takeOverScroll();
    expect(scrollTo).toHaveBeenCalledWith({ top: 600, behavior: 'instant' });
  });

  it('não mexe no que o navegador já rolou, nem numa página aberta agora', () => {
    at(580);
    window.history.replaceState({ scrollY: 600 }, '');
    undo = takeOverScroll();
    undo();
    at(0);
    window.history.replaceState(null, '');
    undo = takeOverScroll();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
