import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

type Listener = (event: { data: { json(): unknown }; waitUntil(p: unknown): void }) => void;

/** Roda o public/sw.js com um `self` falso e devolve o que ele mandou mostrar. */
function push(data: unknown): Record<string, unknown> {
  const listeners: Record<string, Listener> = {};
  const showNotification = vi.fn();
  const self = {
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    registration: { scope: 'https://site.example/monitor-sefaz/', showNotification },
  };
  const code = readFileSync('public/sw.js', 'utf8');
  new Function('self', code)(self);
  listeners.push!({ data: { json: () => data }, waitUntil: () => {} });
  return showNotification.mock.calls[0]![1] as Record<string, unknown>;
}

describe('service worker dos avisos', () => {
  it('com etiqueta, o aviso que troca o anterior toca de novo', () => {
    expect(push({ title: 'SEFAZ-MT', body: 'voltou', tag: 'MT' })).toMatchObject({
      tag: 'MT',
      renotify: true,
    });
  });

  it('sem etiqueta não pede para tocar de novo, porque o navegador recusaria o aviso', () => {
    for (const data of [{ title: 'x' }, { title: 'x', tag: '' }]) {
      expect(push(data)).toMatchObject({ tag: undefined, renotify: false });
    }
  });
});
