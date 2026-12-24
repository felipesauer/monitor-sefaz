import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { useNearViewport } from '../src/hooks/useNearViewport.js';

function Probe({ enabled = true }: { enabled?: boolean }) {
  const [ref, near] = useNearViewport<HTMLDivElement>(enabled);
  return <div ref={ref}>{near ? 'perto' : 'longe'}</div>;
}

/** IntersectionObserver falso: guarda o callback para o teste disparar. */
function stubObserver() {
  const callbacks: IntersectionObserverCallback[] = [];
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: IntersectionObserverCallback) {
        callbacks.push(cb);
      }
      public observe() {}
      public disconnect = disconnect;
    }
  );
  const fire = (isIntersecting: boolean) =>
    act(() => {
      for (const cb of callbacks)
        cb([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
    });
  return { fire, disconnect };
}

afterEach(() => vi.unstubAllGlobals());

describe('useNearViewport', () => {
  it('fica longe até o elemento chegar perto da tela, e não volta atrás', () => {
    const { fire, disconnect } = stubObserver();
    render(<Probe />);
    expect(screen.getByText('longe')).toBeTruthy();
    fire(false);
    expect(screen.getByText('longe')).toBeTruthy();
    fire(true);
    expect(screen.getByText('perto')).toBeTruthy();
    expect(disconnect).toHaveBeenCalled();
  });

  it('desligado, vale como perto logo depois de montar', () => {
    stubObserver();
    render(<Probe enabled={false} />);
    expect(screen.getByText('perto')).toBeTruthy();
  });

  it('sem IntersectionObserver no navegador, vale como perto', () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    render(<Probe />);
    expect(screen.getByText('perto')).toBeTruthy();
  });
});
