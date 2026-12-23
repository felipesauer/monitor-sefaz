/** Prazo do encerramento (ms). O `docker stop` espera 10 s antes do SIGKILL. */
export const SHUTDOWN_DEADLINE_MS = 5_000;

export interface ShutdownDeps {
  /** O que encerrar, em ordem. A falha de um passo não impede os seguintes. */
  readonly steps: readonly (() => unknown)[];
  readonly exit: (code: number) => void;
  readonly logError: (message: string) => void;
  readonly deadlineMs?: number;
}

/**
 * Encerra os passos em ordem e sai do processo. Passado o prazo, sai assim mesmo: um
 * passo preso não pode segurar o contêiner até o Docker matá-lo.
 */
export async function shutdown(deps: ShutdownDeps): Promise<void> {
  const deadlineMs = deps.deadlineMs ?? SHUTDOWN_DEADLINE_MS;
  const timer = setTimeout(() => {
    deps.logError(`Encerramento não terminou em ${deadlineMs / 1000} s; saindo assim mesmo`);
    deps.exit(1);
  }, deadlineMs);
  for (const step of deps.steps) {
    try {
      await step();
    } catch (err) {
      deps.logError(`Falha ao encerrar: ${err instanceof Error ? err.message : err}`);
    }
  }
  clearTimeout(timer);
  deps.exit(0);
}
