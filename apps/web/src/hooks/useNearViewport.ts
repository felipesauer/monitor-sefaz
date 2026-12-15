import { useCallback, useEffect, useState } from 'react';

/**
 * Diz se um elemento já chegou perto da tela, para a home só montar o que fica
 * mais abaixo (gráficos, ocorrências, cards dos estados) quando a pessoa rola
 * até lá. Uma vez perto, fica `true` para sempre: rolar de volta não desmonta.
 *
 * Começa `false` no HTML pré-renderizado e na hidratação, então o markup bate
 * com o do servidor. Com `enabled` falso, ou num navegador sem
 * `IntersectionObserver` (e nos testes), vira `true` logo depois de montar.
 */
export function useNearViewport<T extends Element>(
  enabled = true,
  rootMargin = '800px 0px'
): [(node: T | null) => void, boolean] {
  const [node, setNode] = useState<T | null>(null);
  const [near, setNear] = useState(false);
  const ref = useCallback((el: T | null) => setNode(el), []);

  useEffect(() => {
    if (near) return;
    if (!enabled || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [enabled, near, node, rootMargin]);

  return [ref, near];
}
