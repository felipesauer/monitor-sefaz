import { useEffect, useId, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { ALL_UFS, UF_INFO, type UF } from '@monitor-sefaz/catalog';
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
 * Busca do cabeçalho: digite o estado (nome ou sigla) e vá direto para a
 * página dele. A tecla "/" põe o cursor na busca, como no protótipo.
 */
export function UfSearch({
  className,
  autoFocus,
}: {
  className?: string;
  /** No celular a busca abre por um botão: já entra com o cursor nela. */
  autoFocus?: boolean;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [miss, setMiss] = useState(false);

  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const typing = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const go = (text: string): boolean => {
    const uf = matchUf(text);
    if (uf) window.location.assign(pageHref({ kind: 'uf', uf }));
    return uf !== null;
  };

  return (
    <form
      role="search"
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        setMiss(!go(value));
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
            setMiss(false);
            // Escolher uma opção da lista já leva à página.
            if (OPTIONS.some((o) => o.label === e.target.value)) go(e.target.value);
          }}
        />
        <kbd
          aria-hidden
          className="hidden rounded border px-1.5 font-mono text-[11px] xl:inline"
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
      {miss && (
        <p role="alert" className="sr-only">
          Nenhum estado com esse nome.
        </p>
      )}
    </form>
  );
}
