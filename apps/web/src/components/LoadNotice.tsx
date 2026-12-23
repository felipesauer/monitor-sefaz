import { RefreshCw } from 'lucide-react';

/** O pedaço de uma consulta que o aviso usa (o retorno de `useQuery` serve). */
export interface LoadState {
  data: unknown;
  isError: boolean;
  isFetching: boolean;
  refetch: () => unknown;
}

/**
 * O aviso de que uma leitura falhou, com o botão "Tentar de novo". Sem falha, não
 * desenha nada. Se já havia dado na tela, ele continua lá e o aviso só diz que a
 * atualização falhou: um erro passageiro não apaga o que a pessoa estava lendo.
 */
export function LoadNotice({
  query,
  what,
  className = '',
}: {
  query: LoadState;
  /** O que não carregou, com o artigo: "o status", "as ocorrências". */
  what: string;
  className?: string;
}) {
  if (!query.isError) return null;
  const stale = query.data !== undefined;
  const color = stale ? 'var(--slow)' : 'var(--down)';
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-xl border px-4 py-3 text-sm ${className}`}
      style={{
        background: `color-mix(in srgb, ${color} 8%, var(--surface))`,
        borderColor: `color-mix(in srgb, ${color} 35%, var(--border))`,
      }}
    >
      <p className="min-w-0 flex-[1_1_16rem]">
        {stale
          ? `Não foi possível atualizar ${what}. O que está na tela é da última leitura que deu certo.`
          : `Não foi possível carregar ${what}. A falha foi ao ler o arquivo do monitor: não quer dizer que a SEFAZ esteja fora do ar.`}
      </p>
      <button
        type="button"
        disabled={query.isFetching}
        onClick={() => void query.refetch()}
        className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold disabled:opacity-60"
        style={{ background: 'var(--surface)', color: 'var(--text)' }}
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
        {query.isFetching ? 'Tentando…' : 'Tentar de novo'}
      </button>
    </div>
  );
}
