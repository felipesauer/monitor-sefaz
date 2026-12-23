import { useEffect, useState } from 'react';

/** O relógio da página: a hora de agora (ms), que avança sozinha a cada 15 segundos. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}
