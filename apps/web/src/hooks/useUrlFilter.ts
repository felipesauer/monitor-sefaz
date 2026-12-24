import { useCallback, useEffect, useState } from 'react';

/** Troca um parâmetro do endereço atual, sem criar uma entrada no histórico. */
function writeParam(name: string, value: string | null): void {
  const url = new URL(window.location.href);
  if (value === null) url.searchParams.delete(name);
  else url.searchParams.set(name, value);
  // A vírgula não precisa de escape, e o endereço fica legível para quem o recebe.
  url.search = url.search.replaceAll('%2C', ',');
  try {
    window.history.replaceState(window.history.state, '', url);
  } catch {
    // O Safari recusa mais de 100 trocas em 30 segundos: o filtro vale do mesmo jeito.
  }
}

/**
 * Um filtro que fica no endereço (`?uf=MT`): recarregar mantém a escolha, e o link
 * mandado a outra pessoa abre do mesmo jeito. O primeiro desenho usa `fallback`, como o
 * HTML pré-renderizado; o endereço só é lido depois. Valor fora de `options` é ignorado,
 * e a escolha padrão tira o parâmetro.
 */
export function useUrlFilter<T extends string>(
  name: string,
  fallback: T,
  options: readonly T[]
): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get(name)?.toLowerCase();
    const known = raw && options.find((o) => o.toLowerCase() === raw);
    if (known) setValue(known);
    // Só na abertura: depois, quem manda é a escolha feita na página.
  }, []);
  const choose = useCallback(
    (next: T) => {
      setValue(next);
      writeParam(name, next === fallback ? null : next);
    },
    [name, fallback]
  );
  return [value, choose];
}

/** O mesmo para um texto livre, como o nome procurado numa busca. */
export function useUrlText(name: string, maxLength = 80): [string, (value: string) => void] {
  const [value, setValue] = useState('');
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get(name)?.trim();
    if (raw) setValue(raw.slice(0, maxLength));
  }, []);
  const change = useCallback(
    (next: string) => {
      setValue(next);
      writeParam(name, next.trim() || null);
    },
    [name]
  );
  return [value, change];
}

/**
 * O mesmo para uma escolha de vários, separados por vírgula (`?ufs=SP,MG`). Devolve sempre na
 * ordem de `options`, sem repetir nem trazer o que não existe; vazio quer dizer todos.
 */
export function useUrlList<T extends string>(
  name: string,
  options: readonly T[]
): [readonly T[], (value: readonly T[]) => void] {
  const [value, setValue] = useState<readonly T[]>([]);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get(name)?.toLowerCase().split(',');
    const known = options.filter((o) => raw?.some((r) => r.trim() === o.toLowerCase()));
    if (known.length > 0) setValue(known);
  }, []);
  const choose = useCallback(
    (next: readonly T[]) => {
      const known = options.filter((o) => next.includes(o));
      setValue(known);
      writeParam(name, known.join(',') || null);
    },
    [name, options]
  );
  return [value, choose];
}
