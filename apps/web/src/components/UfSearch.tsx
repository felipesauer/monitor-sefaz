import { useEffect, useId, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { ALL_UFS, UF_INFO, type UF } from '@monitor-sefaz/catalog';
import { navigate } from '../lib/navigation.js';
import { pageHref } from '../lib/pages.js';

const OPTIONS = [...ALL_UFS]
  .sort((a, b) => UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR'))
  .map((uf) => ({ uf, label: `${UF_INFO[uf].nome} (${uf})` }));

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .trim()
    .toLowerCase();

/** A UF que o texto digitado aponta: pela sigla, pelo nome ou pela opção da lista. */
export function matchUf(text: string): UF | null {
  const q = normalize(text);
  if (!q) return null;
  const found =
    OPTIONS.find((o) => normalize(o.label) === q) ??
    OPTIONS.find((o) => o.uf.toLowerCase() === q.replace(/^sefaz[-\s]?/, '')) ??
    OPTIONS.find((o) => normalize(UF_INFO[o.uf].nome) === q);
  return found?.uf ?? null;
}

/**
 * Os estados que o texto pode ser: um só quando ele aponta um estado certo, ou
 * todos os que têm uma palavra que começa assim ("mato" → os dois Mato Grosso).
 */
export function searchUfs(text: string): UF[] {
  const exact = matchUf(text);
  if (exact) return [exact];
  const q = normalize(text).replace(/^sefaz[-\s]?/, '');
  if (!q) return [];
  return OPTIONS.filter((o) => ` ${normalize(UF_INFO[o.uf].nome)}`.includes(` ${q}`)).map(
    (o) => o.uf
  );
}

/**
 * Busca do cabeçalho: digite o estado (nome, parte do nome ou sigla) e vá para a
 * página dele. Quando mais de um casa, lista os que casam.
 */
export function UfSearch({
  className = '',
  autoFocus,
}: {
  className?: string;
  /** A busca aberta por um botão já entra com o cursor nela. */
  autoFocus?: boolean;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  /** O que a última busca achou; `null` enquanto ninguém buscou o texto atual. */
  const [found, setFound] = useState<UF[] | null>(null);
  const miss = found?.length === 0;

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const search = (text: string) => {
    const ufs = searchUfs(text);
    if (ufs.length === 1) navigate({ kind: 'uf', uf: ufs[0]! });
    setFound(ufs.length === 1 || !text.trim() ? null : ufs);
  };

  return (
    <form
      role="search"
      className={`relative ${className}`}
      onSubmit={(e) => {
        e.preventDefault();
        search(value);
      }}
    >
      <label
        className="flex h-9 items-center gap-2 rounded-[10px] border px-3 text-sm"
        style={{ background: 'var(--surface-2)', color: 'var(--text-dim)' }}
      >
        <Search aria-hidden className="h-4 w-4 shrink-0" />
        <span className="sr-only">Buscar estado</span>
        <input
          ref={inputRef}
          type="search"
          list={listId}
          value={value}
          placeholder="Buscar estado"
          aria-invalid={miss || undefined}
          className="w-full min-w-0 bg-transparent outline-none placeholder:text-[var(--text-dim)]"
          style={{ color: 'var(--text)' }}
          onChange={(e) => {
            setValue(e.target.value);
            setFound(null);
            // Escolher uma opção da lista já leva à página.
            if (OPTIONS.some((o) => o.label === e.target.value)) search(e.target.value);
          }}
        />
        <kbd
          aria-hidden
          className="hidden rounded border px-1.5 font-mono text-[11px] md:inline"
          style={{ color: 'var(--text-dim)' }}
        >
          /
        </kbd>
      </label>
      <datalist id={listId}>
        {OPTIONS.map((o) => (
          <option key={o.uf} value={o.label} />
        ))}
      </datalist>
      {found && (
        <div
          className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-[10px] border p-1.5 text-sm"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-lift)' }}
        >
          <p role="status" className="px-2 py-1 text-xs" style={{ color: 'var(--text-dim)' }}>
            {miss ? 'Nenhum estado com esse nome.' : `${found.length} estados com esse nome:`}
          </p>
          {!miss && (
            <ul className="max-h-60 overflow-y-auto">
              {found.map((uf) => (
                <li key={uf}>
                  <a
                    href={pageHref({ kind: 'uf', uf })}
                    className="flex min-h-9 items-center rounded-md px-2 font-medium hover:bg-[var(--surface-2)]"
                    style={{ color: 'var(--link)' }}
                  >
                    {UF_INFO[uf].nome} ({uf})
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
