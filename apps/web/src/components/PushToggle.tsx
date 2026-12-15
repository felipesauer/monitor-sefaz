import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import {
  currentSubscription,
  disablePush,
  enablePush,
  loadPushConfig,
  pushSupported,
  storedUfs,
  type PushConfig,
} from '../lib/push.js';

type State = 'hidden' | 'off' | 'on' | 'denied';

/**
 * "Receber avisos da SEFAZ-XX neste navegador". Só aparece depois de montar
 * (no HTML pré-renderizado não há navegador para perguntar) e quando o Worker
 * tem a chave VAPID para entregar.
 */
export function PushToggle({ uf }: { uf: string }) {
  const [state, setState] = useState<State>('hidden');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [config, setConfig] = useState<PushConfig | null>(null);

  useEffect(() => {
    if (!pushSupported()) return;
    let cancelled = false;
    void (async () => {
      const loaded = await loadPushConfig();
      if (cancelled || !loaded) return;
      setConfig(loaded);
      if (Notification.permission === 'denied') {
        setState('denied');
        return;
      }
      const sub = await currentSubscription(loaded).catch(() => null);
      if (cancelled) return;
      const on = sub !== null && Notification.permission === 'granted' && storedUfs().includes(uf);
      setState(on ? 'on' : 'off');
    })();
    return () => {
      cancelled = true;
    };
  }, [uf]);

  if (state === 'hidden') return null;

  const sefaz = `SEFAZ-${uf}`;

  async function toggle(on: boolean) {
    if (!config) return;
    setBusy(true);
    setMessage(null);
    try {
      if (on) {
        await enablePush(config, uf);
        setState('on');
        setMessage(
          `Pronto. Quando a ${sefaz} cair, voltar ou entrar em contingência, você recebe um aviso.`
        );
      } else {
        await disablePush(config, uf);
        setState('off');
        setMessage(`Avisos da ${sefaz} desligados neste navegador.`);
      }
    } catch {
      if (Notification.permission === 'denied') setState('denied');
      else setMessage('Não foi possível mudar os avisos agora. Tente de novo em instantes.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label={`Avisos da ${sefaz} no navegador`}
      className="flex flex-col gap-2 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <div className="flex items-start gap-2 text-sm">
        <Bell
          className="mt-0.5 h-4 w-4 shrink-0"
          style={{ color: 'var(--link)' }}
          aria-hidden="true"
        />
        <p style={{ color: 'var(--text-dim)' }}>
          {state === 'denied'
            ? `Os avisos estão bloqueados nas configurações deste navegador. Libere as notificações do site para receber os da ${sefaz}.`
            : (message ??
              (state === 'on'
                ? `Avisos da ${sefaz} ligados neste navegador.`
                : `Receba um aviso no navegador quando a ${sefaz} cair, voltar ou entrar em contingência.`))}
        </p>
      </div>
      {state !== 'denied' && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggle(state === 'off')}
          className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-95 disabled:opacity-60"
          style={
            state === 'off'
              ? { background: 'var(--accent)', color: '#fff', borderColor: 'transparent' }
              : { background: 'var(--surface)', color: 'var(--text)', borderColor: 'var(--border)' }
          }
        >
          {state === 'off' ? (
            <Bell className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          {busy ? 'Um instante…' : state === 'off' ? 'Ativar avisos' : 'Desligar avisos'}
        </button>
      )}
    </section>
  );
}
