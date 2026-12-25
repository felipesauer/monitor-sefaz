import { useNow } from '../hooks/useNow.js';
import { COLLECT_INTERVAL_MS, formatAge, isStale } from '../lib/time.js';
import { stateTextColor } from './serviceState.js';

interface UpdateInfoProps {
  /** Timestamp ISO da última atualização dos dados; ausente enquanto carrega. */
  generatedAt?: string;
}

/** Quanto falta para a próxima coleta. Atrasada, não promete hora. */
function nextRound(elapsed: number): string {
  const remaining = COLLECT_INTERVAL_MS - elapsed;
  if (remaining <= 0) return 'próxima a qualquer momento';
  return remaining < 60_000 ? 'próxima em menos de 1 min' : `próxima em ~${formatAge(remaining)}`;
}

/**
 * Mostra "Atualizado há X · próxima em ~Y", com tempo relativo que avança
 * sozinho. Deixa clara a frescura do dado; passados `STALE_AFTER_MS` sem coleta
 * nova, avisa que os status podem estar velhos.
 */
export function UpdateInfo({ generatedAt }: UpdateInfoProps) {
  const now = useNow();

  const generated = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  if (Number.isNaN(generated)) {
    // Mesma linha, sem o horário: reserva a altura até o status chegar.
    return (
      <p className="-mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        <span
          aria-hidden
          className="color-mark inline-block h-2 w-2 rounded-full"
          style={{ background: 'var(--border)' }}
        />
        Lendo as fontes públicas da SEFAZ…
      </p>
    );
  }

  const elapsed = now - generated;

  if (isStale(generated, now)) {
    return (
      <p
        role="status"
        className="-mt-1 flex items-center gap-2 text-xs"
        style={{ color: stateTextColor('var(--slow)') }}
      >
        <span
          aria-hidden
          className="color-mark inline-block h-2 w-2 rounded-full"
          style={{ background: 'var(--slow)' }}
        />
        Sem coleta nova há {formatAge(elapsed)}: os status podem estar desatualizados.
      </p>
    );
  }

  return (
    <p className="-mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
      <span
        aria-hidden
        className="animate-live color-mark inline-block h-2 w-2 rounded-full"
        style={{ background: 'var(--ok)' }}
      />
      Atualizado há {formatAge(elapsed)} · {nextRound(elapsed)}
    </p>
  );
}
