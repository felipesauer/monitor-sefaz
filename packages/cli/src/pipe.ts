interface BreakableStream {
  on(event: 'error', listener: (err: NodeJS.ErrnoException) => void): unknown;
}

/** O pedaço do `process` que o encerramento usa. */
interface ExitingProcess {
  exitCode?: number | string | null | undefined;
  exit(code: number | string): unknown;
}

/**
 * Quem lê a saída pode fechar o pipe antes do fim (`monitor-sefaz status | head -1`):
 * sem isto, o Node derruba o processo com um EPIPE na tela. O comando que já tem
 * resultado sai com o código dele; o que ainda espera (o `watch`) sai com 1, porque
 * parar no meio não é "tudo normal".
 */
export function exitOnBrokenPipe(
  streams: readonly BreakableStream[],
  proc: ExitingProcess = process
): void {
  for (const stream of streams) {
    stream.on('error', (err) => {
      if (err.code !== 'EPIPE') throw err;
      // O `status` escreve e termina em seguida: dá tempo de ele gravar o código de saída.
      setImmediate(() => proc.exit(proc.exitCode ?? 1));
    });
  }
}

/** O pedaço de uma saída que diz quando o texto já foi todo embora. */
interface FlushableStream {
  write(text: string, done: () => void): unknown;
}

/** Quanto o processo espera para terminar sozinho, depois de escrever tudo. */
export const EXIT_GRACE_MS = 1_000;

/**
 * Garante que o comando termina. No Node 22, uma conexão que o proxy derruba é refeita
 * sem parar por baixo do `fetch`, mesmo depois do erro, e o processo ficava vivo para
 * sempre. O timer é `unref`: sem nada pendente, o Node sai na hora, por conta própria.
 */
export async function exitWhenWritten(
  streams: readonly FlushableStream[],
  proc: ExitingProcess = process,
  graceMs: number = EXIT_GRACE_MS
): Promise<void> {
  await Promise.all(streams.map((s) => new Promise<void>((done) => s.write('', () => done()))));
  setTimeout(() => proc.exit(proc.exitCode ?? 0), graceMs).unref();
}
