import { useCallback, useEffect, useRef, useState } from 'react';

/** Quanto tempo o botão mostra se deu certo ou não. */
const FEEDBACK_MS = 2000;

/** O que o botão diz quando o navegador nega a área de transferência. */
export const COPY_FAILED = 'Não deu para copiar';

export type CopyState = 'idle' | 'copied' | 'failed';

export interface Copy {
  readonly state: CopyState;
  /**
   * O navegador tem a área de transferência? Fora de HTTPS e em navegador antigo, não.
   * `null` no HTML pré-renderizado, até a página montar.
   */
  readonly supported: boolean | null;
  readonly copy: (text: string) => void;
}

/** Copia um texto e conta por 2 segundos, a partir do último clique, se deu certo. */
export function useCopy(): Copy {
  const [state, setState] = useState<CopyState>('idle');
  const [supported, setSupported] = useState<boolean | null>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    setSupported(!!navigator.clipboard);
    return () => window.clearTimeout(timer.current);
  }, []);

  const copy = useCallback((text: string) => {
    const show = (next: CopyState) => {
      window.clearTimeout(timer.current);
      setState(next);
      timer.current = window.setTimeout(() => setState('idle'), FEEDBACK_MS);
    };
    navigator.clipboard?.writeText(text).then(
      () => show('copied'),
      () => show('failed')
    );
  }, []);

  return { state, supported, copy };
}
