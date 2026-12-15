import { useEffect, useState } from 'react';

interface UpdateInfoProps {
  /** Timestamp ISO da última atualização dos dados; ausente enquanto carrega. */
  generatedAt?: string;
  /** Intervalo entre atualizações da fonte (ms) — para estimar a próxima. */
  refreshIntervalMs: number;
}

/**
 * Sem coleta nova há este tempo, o aviso troca de tom: a coleta parou e o que
 * aparece na tela pode estar velho. Mesmo limite do vigia do Worker.
 */
export const STALE_AFTER_MS = 30 * 60_000;

function formatRelative(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  return `${h}h`;
}

/**
 * Mostra "Atualizado há X · próxima em ~Y", com tempo relativo que avança
 * sozinho (tick a cada 15s). Deixa clara a frescura do dado; passados
 * `STALE_AFTER_MS` sem coleta nova, avisa que os status podem estar velhos.
 */
export function UpdateInfo({ generatedAt, refreshIntervalMs }: UpdateInfoProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const generated = generatedAt ? Date.parse(generatedAt) : Number.NaN;
  if (Number.isNaN(generated)) {
    // Mesma linha, sem o horário: reserva a altura até o status chegar.
    return (
      <p className="-mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
        <span
          aria-hidden
          className="inline-block h-2 w-2 rounded-full"
          style={{ background: 'var(--border)' }}
        />
        Lendo as fontes públicas da SEFAZ…
      </p>
    );
  }

  const elapsed = now - generated;
  const remaining = refreshIntervalMs - (elapsed % refreshIntervalMs);

  if (elapsed >= STALE_AFTER_MS) {
    return (
      <p
        role="status"
        className="-mt-1 flex items-center gap-2 text-xs"
        style={{ color: 'var(--slow)' }}
      >
        <span
          aria-hidden
          className="inline-block h-2 w-2 rounded-full"
          style={{ background: 'var(--slow)' }}
        />
        Sem coleta nova há {formatRelative(elapsed)}: os status podem estar desatualizados.
      </p>
    );
  }

  return (
    <p className="-mt-1 flex items-center gap-2 text-xs" style={{ color: 'var(--text-dim)' }}>
      <span
        aria-hidden
        className="inline-block h-2 w-2 rounded-full"
        style={{ background: 'var(--ok)', animation: 'ping 2s ease-in-out infinite' }}
      />
      Atualizado há {formatRelative(elapsed)} · próxima em ~{formatRelative(remaining)}
    </p>
  );
}
