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
