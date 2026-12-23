import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { exitOnBrokenPipe, exitWhenWritten } from '../src/pipe.js';

const epipe = () => Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
const tick = () => new Promise((resolve) => setImmediate(resolve));

function fakeProcess() {
  const exits: number[] = [];
  const stream = new EventEmitter();
  const proc = {
    exitCode: undefined as number | undefined,
    exit: (code: number) => void exits.push(code),
  };
  exitOnBrokenPipe([stream], proc);
  return { stream, proc, exits };
}

describe('exitOnBrokenPipe', () => {
  it('com o leitor do pipe fechado, encerra com o código do comando que já terminou', async () => {
    const { stream, proc, exits } = fakeProcess();
    stream.emit('error', epipe());
    proc.exitCode = 2;
    await tick();
    expect(exits).toEqual([2]);
  });

  it('um comando no meio (o watch) sai com 1, e nunca com 0', async () => {
    const { stream, exits } = fakeProcess();
    stream.emit('error', epipe());
    await tick();
    expect(exits).toEqual([1]);
  });

  it('não esconde outros erros de escrita', () => {
    const { stream } = fakeProcess();
    expect(() => stream.emit('error', new Error('ENOSPC'))).toThrow('ENOSPC');
  });
});

describe('exitWhenWritten', () => {
  it('encerra com o código do comando o processo que algo ainda segura', async () => {
    const { proc, exits } = fakeProcess();
    proc.exitCode = 1;
    // O teste espera mais que o prazo: é ele que segura o processo.
    await exitWhenWritten([{ write: (_text, done) => done() }], proc, 5);
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(exits).toEqual([1]);
  });

  it('espera a saída ser toda escrita antes de contar o prazo', async () => {
    const { proc, exits } = fakeProcess();
    let flush = () => {};
    const written = exitWhenWritten(
      [{ write: (_text, done) => void (flush = done) }, { write: (_text, done) => done() }],
      proc,
      1
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(exits).toEqual([]);
    flush();
    await written;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(exits).toEqual([0]);
  });
});
