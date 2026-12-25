import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadFully, takeOverScroll } from '../src/lib/navigation.js';

describe('takeOverScroll', () => {
  const scrollTo = vi.fn();
  let undo = (): void => {};
  const at = (y: number) => vi.stubGlobal('scrollY', y);
  /** Sai da página em `y` e abre de novo por `type`, com o navegador deixando no topo. */
  const leaveAndOpen = (y: number, type: string) => {
    undo = takeOverScroll();
    at(y);
    window.dispatchEvent(new Event('pagehide'));
    undo();
    at(0);
    vi.spyOn(window.performance, 'getEntriesByType').mockReturnValue([
      { type } as unknown as PerformanceEntry,
    ]);
    undo = takeOverScroll();
  };

  beforeEach(() => {
    vi.stubGlobal('scrollTo', scrollTo);
    // O jsdom não tem: o valor começa como o do navegador.
    Object.defineProperty(window.history, 'scrollRestoration', {
      value: 'auto',
      writable: true,
      configurable: true,
    });
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    undo();
    scrollTo.mockReset();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(window.history, 'scrollRestoration');
    window.sessionStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('toma a rolagem com a página aberta e a devolve ao navegador na saída', () => {
    undo = takeOverScroll();
    expect(window.history.scrollRestoration).toBe('manual');
    window.dispatchEvent(new Event('pagehide'));
    expect(window.history.scrollRestoration).toBe('auto');
  });

  it.each(['reload', 'back_forward'])(
    'se o navegador não rolou (%s), volta ao ponto da saída, sem animação',
    (type) => {
      leaveAndOpen(600, type);
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 600, behavior: 'instant' });
    }
  );

  it('quem chega à página por um link começa do topo', () => {
    leaveAndOpen(600, 'navigate');
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('não mexe no que o navegador já rolou, nem usa o ponto de outra página', () => {
    leaveAndOpen(600, 'reload');
    scrollTo.mockReset();
    undo();
    at(580);
    undo = takeOverScroll();
    undo();
    at(0);
    window.history.replaceState(null, '', '/sefaz-sp/');
    undo = takeOverScroll();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  // O último: depois do `loadFully`, a página de verdade já não existe.
  it('a carga completa de outra página não leva a rolagem da anterior', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    loadFully();
    leaveAndOpen(600, 'reload');
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
