import type { ServiceStateValue } from '@monitor-sefaz/contracts';
import { STATE_META, stateTextColor } from './serviceState.js';

/**
 * O sinal de estado de um chip pequeno: a bolinha quando está operacional (ou ainda sem
 * estado) e, fora disso, o ícone do estado, que se distingue também sem ver a cor.
 */
export function StateMark({ state }: { state: ServiceStateValue | undefined }) {
  if (!state || state === 'OPERATIONAL') {
    return (
      <span
        aria-hidden
        className="color-mark h-[7px] w-[7px] shrink-0 rounded-full"
        style={{ background: state ? STATE_META[state].color : 'var(--border)' }}
      />
    );
  }
  const { icon: Icon, color } = STATE_META[state];
  return (
    <Icon
      aria-hidden
      size={12}
      strokeWidth={2.5}
      className="shrink-0"
      style={{ color: stateTextColor(color) }}
    />
  );
}

/**
 * O estado em texto para o leitor de tela, logo depois do nome: "CT-e: indisponível".
 * Operacional fica de fora, para não repetir a mesma palavra em cada chip.
 */
export function StateSuffix({ state }: { state: ServiceStateValue | undefined }) {
  if (!state || state === 'OPERATIONAL') return null;
  return <span className="sr-only">: {STATE_META[state].label.toLowerCase()}</span>;
}
