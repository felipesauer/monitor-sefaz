import { Suspense, type ReactNode } from 'react';

/**
 * Hidrata este pedaço da página depois do resto, em fatias. Na hidratação, o
 * React deixa cada fronteira de Suspense que já veio pronta no HTML para uma
 * passada de prioridade baixa, que cede a vez ao navegador a cada poucos
 * milissegundos. Sem isso, a home inteira (mapa, 27 estados, rodapé) era
 * hidratada numa tarefa só, e o celular ficava travado por quase 1 segundo.
 *
 * O HTML é o mesmo com ou sem a fronteira, e nada aqui suspende: o fallback
 * nunca aparece. Use só abaixo do que a pessoa vê primeiro.
 */
export function HydrateLater({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
