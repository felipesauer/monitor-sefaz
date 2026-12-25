import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, RefreshCw } from 'lucide-react';
import {
  currentSubscription,
  disablePush,
  enablePush,
  loadPushConfig,
  PushLimitError,
  PushStorageError,
  pushSupported,
  storedUfs,
  type PushConfig,
} from '../lib/push.js';

/**
 * - `mounting`: ainda no HTML pré-renderizado (não há navegador para perguntar);
 * - `checking`: montou e está lendo a permissão e a assinatura;
 * - `unavailable`: navegador sem Web Push;
 * - `notOffered`: esta instalação não tem o serviço de avisos (sem Worker ou sem chave);
 * - `offline`: o serviço de avisos não respondeu agora;
 * - `off` / `on`: avisos desligados / ligados para a UF neste navegador;
 * - `denied`: notificações bloqueadas nas configurações do navegador.
 */
type State =
  'mounting' | 'checking' | 'unavailable' | 'notOffered' | 'offline' | 'off' | 'on' | 'denied';

const BADGE: Record<Exclude<State, 'mounting'>, { label: string; color: string }> = {
  checking: { label: 'Verificando', color: 'var(--text-dim)' },
  unavailable: { label: 'Indisponível', color: 'var(--text-dim)' },
  notOffered: { label: 'Indisponível', color: 'var(--text-dim)' },
  offline: { label: 'Fora do ar', color: 'var(--slow)' },
  off: { label: 'Desligado', color: 'var(--text-dim)' },
  on: { label: 'Ligado', color: 'var(--ok)' },
  denied: { label: 'Bloqueado', color: 'var(--down)' },
};

/** Por que não deu para ligar ou desligar, quando se sabe o motivo. */
function failure(action: 'ligar' | 'desligar', err: unknown): string {
  return err instanceof PushLimitError || err instanceof PushStorageError
    ? `Não foi possível ${action} os avisos: ${err.message}.`
    : `Não foi possível ${action} os avisos agora. Tente de novo em instantes.`;
}

/**
 * De uma UF (`uf`), ou de outro assunto que a coleta avisa, como a NFS-e
 * Nacional ou as Notas Técnicas: `topic` é a chave da assinatura, `of` completa
 * "Avisos ..." ("da NFS-e Nacional") e `when` completa "quando ..." ("a NFS-e
 * Nacional cair ou voltar").
 */
export type PushToggleProps = { uf: string } | { topic: string; of: string; when: string };

/**
 * "Receber avisos da SEFAZ-XX neste navegador". O bloco fica sempre na página
 * depois de montar e mostra em que pé os avisos estão: ligados, desligados ou
 * bloqueados. Recusar o pedido do navegador não some com o botão: dá para
 * pedir de novo ou, se o navegador bloqueou, conferir depois de liberar.
 */
export function PushToggle(props: PushToggleProps) {
  const [state, setState] = useState<State>('mounting');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [config, setConfig] = useState<PushConfig | null>(null);
  /** Sobe a cada "Tentar de novo", para reler o serviço de avisos. */
  const [attempt, setAttempt] = useState(0);

  const uf = 'uf' in props ? props.uf : props.topic;
  const of = 'uf' in props ? `da SEFAZ-${props.uf}` : props.of;
  const when =
    'uf' in props ? `a SEFAZ-${props.uf} cair, voltar ou entrar em contingência` : props.when;

  /** Lê a permissão e a assinatura atuais e devolve o estado certo. */
  const refresh = useCallback(
    async (loaded: PushConfig): Promise<State> => {
      if (Notification.permission === 'denied') return 'denied';
      const sub = await currentSubscription(loaded).catch(() => null);
      const on = sub !== null && Notification.permission === 'granted' && storedUfs().includes(uf);
      return on ? 'on' : 'off';
    },
    [uf]
  );

  useEffect(() => {
    let cancelled = false;
    let loadedConfig: PushConfig | null = null;
    let status: PermissionStatus | null = null;
    setState('checking');
    if (!pushSupported()) {
      setState('unavailable');
      return;
    }
    const onPermissionChange = () => {
      if (!loadedConfig) return;
      void refresh(loadedConfig).then((next) => {
        if (cancelled) return;
        setMessage(null);
        setState(next);
      });
    };
    void (async () => {
      let loaded: PushConfig | null;
      try {
        loaded = await loadPushConfig();
      } catch {
        if (!cancelled) setState('offline');
        return;
      }
      if (cancelled) return;
      if (!loaded) {
        setState('notOffered');
        return;
      }
      loadedConfig = loaded;
      setConfig(loaded);
      const next = await refresh(loaded);
      if (!cancelled) setState(next);
      // Acompanha a permissão ao vivo: liberar ou bloquear nas configurações
      // do navegador atualiza o bloco sem recarregar a página.
      try {
        status = (await navigator.permissions?.query({ name: 'notifications' })) ?? null;
        status?.addEventListener('change', onPermissionChange);
      } catch {
        status = null;
      }
    })();
    return () => {
      cancelled = true;
      status?.removeEventListener('change', onPermissionChange);
    };
  }, [uf, refresh, attempt]);

  if (state === 'mounting') return null;

  async function enable() {
    if (!config) return;
    setBusy(true);
    setMessage(null);
    try {
      await enablePush(config, uf);
      setState('on');
      setMessage(`Pronto. Quando ${when}, você recebe um aviso.`);
    } catch (err) {
      if (Notification.permission === 'denied') {
        setState('denied');
      } else if (Notification.permission === 'default') {
        // Fechou o pedido do navegador sem responder: dá para pedir de novo.
        setState('off');
        setMessage(
          'O navegador não recebeu sua resposta. Clique em Ativar avisos para tentar de novo.'
        );
      } else {
        setState(await refresh(config));
        setMessage(failure('ligar', err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    if (!config) return;
    setBusy(true);
    setMessage(null);
    try {
      await disablePush(config, uf);
      setState('off');
      setMessage(`Avisos ${of} desligados neste navegador.`);
    } catch (err) {
      setState(await refresh(config));
      setMessage(failure('desligar', err));
    } finally {
      setBusy(false);
    }
  }

  /** O serviço não respondeu: lê de novo. */
  function retry() {
    setMessage(null);
    setAttempt((n) => n + 1);
  }

  /** Bloqueado: confere de novo, para quem já liberou nas configurações. */
  async function recheck() {
    if (!config) return;
    setBusy(true);
    const next = await refresh(config);
    setBusy(false);
    if (next === 'denied') {
      setState('denied');
      setMessage(
        'Ainda bloqueado. Clique no cadeado ao lado do endereço do site, libere as Notificações e clique em Verificar de novo.'
      );
      return;
    }
    setMessage(null);
    setState(next);
  }

  const text =
    message ??
    {
      checking: `Verificando os avisos ${of} neste navegador…`,
      unavailable: `Este navegador não recebe avisos. No iPhone, adicione o site à Tela de Início e abra por lá para ativar os avisos ${of}.`,
      notOffered: `Esta instalação do monitor não envia avisos no navegador.`,
      offline: `O serviço de avisos do monitor não respondeu agora. O problema não é do seu navegador: tente de novo em instantes.`,
      off: `Receba um aviso no navegador quando ${when}.`,
      on: `Avisos ${of} ligados neste navegador.`,
      denied: `As notificações deste site estão bloqueadas no navegador. Libere no cadeado ao lado do endereço e clique em Verificar de novo.`,
    }[state];

  const badge = BADGE[state];
  const primary = state === 'off';
  const label = busy
    ? 'Um instante…'
    : state === 'on'
      ? 'Desligar avisos'
      : state === 'denied'
        ? 'Verificar de novo'
        : state === 'offline'
          ? 'Tentar de novo'
          : 'Ativar avisos';
  const Icon =
    state === 'on' ? BellOff : state === 'denied' || state === 'offline' ? RefreshCw : Bell;
  const onClick =
    state === 'on' ? disable : state === 'denied' ? recheck : state === 'offline' ? retry : enable;
  const disabled =
    busy || state === 'checking' || state === 'unavailable' || state === 'notOffered';

  return (
    <section
      aria-label={`Avisos ${of} no navegador`}
      className="flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <div className="flex items-start gap-2 text-sm">
        <Bell
          className="mt-0.5 h-4 w-4 shrink-0"
          style={{ color: 'var(--link)' }}
          aria-hidden="true"
        />
        <p style={{ color: 'var(--text-dim)' }} aria-live="polite">
          <span
            className="mr-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold"
            style={{
              background: `color-mix(in srgb, ${badge.color} 14%, var(--surface))`,
              color: 'var(--text)',
            }}
          >
            <span
              className="color-mark h-1.5 w-1.5 rounded-full"
              style={{ background: badge.color }}
              aria-hidden="true"
            />
            {badge.label}
          </span>
          {text}
        </p>
      </div>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void onClick()}
        className="inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-60"
        style={
          primary
            ? { background: 'var(--accent)', color: '#fff', borderColor: 'transparent' }
            : { background: 'var(--surface)', color: 'var(--text)', borderColor: 'var(--border)' }
        }
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </button>
    </section>
  );
}
