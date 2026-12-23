import { describe, expect, it, vi } from 'vitest';
import { shutdown } from '../src/shutdown.js';

describe('shutdown', () => {
  it('encerra tudo em ordem, mesmo com um passo falhando, e sai com 0', async () => {
    const order: string[] = [];
    const exit = vi.fn();
    const logError = vi.fn();
    await shutdown({
      steps: [
        () => order.push('coleta'),
        () => Promise.reject(new Error('já fechada')),
        async () => order.push('api'),
      ],
      exit,
      logError,
    });
    expect(order).toEqual(['coleta', 'api']);
    expect(logError).toHaveBeenCalledWith('Falha ao encerrar: já fechada');
    expect(exit.mock.calls).toEqual([[0]]);
  });

  it('com um passo preso, sai no prazo em vez de esperar o SIGKILL', async () => {
    const logError = vi.fn();
    const code = await new Promise<number>((resolve) => {
      void shutdown({
        steps: [() => new Promise(() => {})],
        exit: resolve,
        logError,
        deadlineMs: 20,
      });
    });
    expect(code).toBe(1);
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('não terminou'));
  });
});
