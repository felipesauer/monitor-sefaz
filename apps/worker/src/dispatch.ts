/**
 * Despachante da coleta. O Cron Trigger do Worker não coleta mais: no plano
 * Workers Free cada execução agendada tem 10 ms de CPU, e uma rodada de coleta
 * gasta ~160 ms, então mais da metade era cortada (`exceededResources`). O
 * trabalho pesado foi para o GitHub Actions; daqui só sai o pedido, uma chamada
 * de API com CPU desprezível.
 */

/** Workflow que faz a coleta, no branch padrão. */
export const COLLECT_WORKFLOW = 'collect.yml';

/** Workflow que abre (ou atualiza) a issue de coleta parada. */
export const STALE_ISSUE_WORKFLOW = 'collection-stalled.yml';

/**
 * Prazo da chamada ao GitHub, resposta inteira. O pedido de execução responde em menos
 * de 1 s; sem o prazo, um GitHub que não responde prendia o cron.
 */
export const DISPATCH_TIMEOUT_MS = 10_000;

export interface DispatchEnv {
  /** Token fine-grained: só este repositório, Actions: read and write. */
  GITHUB_DISPATCH_TOKEN?: string;
  /** `dono/repo`; vem do `[vars]` do wrangler.toml. */
  GITHUB_REPOSITORY?: string;
}

export interface DispatchResult {
  readonly ok: boolean;
  readonly status: number | null;
  readonly detail: string;
}

/** Há token e repositório para pedir uma execução ao GitHub? */
export function canDispatch(env: DispatchEnv): boolean {
  return Boolean(env.GITHUB_DISPATCH_TOKEN && env.GITHUB_REPOSITORY);
}

/** Pede ao GitHub uma execução do `collect.yml` no `main`. Nunca lança. */
export function dispatchCollect(
  env: DispatchEnv,
  fetchImpl: typeof fetch = fetch
): Promise<DispatchResult> {
  return dispatchWorkflow(env, COLLECT_WORKFLOW, undefined, fetchImpl);
}

/**
 * Pede ao GitHub uma execução de `workflow` no `main`, com `inputs` opcionais.
 * O mesmo token serve: Actions read and write vale para todos os workflows do
 * repositório. Nunca lança.
 */
export async function dispatchWorkflow(
  env: DispatchEnv,
  workflow: string,
  inputs?: Readonly<Record<string, string>>,
  fetchImpl: typeof fetch = fetch
): Promise<DispatchResult> {
  if (!canDispatch(env)) {
    return {
      ok: false,
      status: null,
      detail: 'sem GITHUB_DISPATCH_TOKEN ou GITHUB_REPOSITORY; nada a despachar',
    };
  }
  const url = `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}/dispatches`;
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'monitor-sefaz-worker',
      },
      body: JSON.stringify(inputs ? { ref: 'main', inputs } : { ref: 'main' }),
      signal: AbortSignal.timeout(DISPATCH_TIMEOUT_MS),
    });
    if (res.status === 204) {
      return { ok: true, status: 204, detail: `${workflow} despachado` };
    }
    const body = (await res.text()).slice(0, 200);
    return { ok: false, status: res.status, detail: body };
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      const detail = `o GitHub não respondeu em ${DISPATCH_TIMEOUT_MS / 1000} s`;
      return { ok: false, status: null, detail };
    }
    return { ok: false, status: null, detail: err instanceof Error ? err.message : String(err) };
  }
}
