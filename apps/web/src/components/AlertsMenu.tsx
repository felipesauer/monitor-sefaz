import { useEffect, useId, useRef, useState } from 'react';
import { Bell, Rss, X } from 'lucide-react';
import { ALL_UFS, UF_INFO } from '@monitor-sefaz/catalog';
import { PUSH_CHANGE_EVENT, storedUfs } from '../lib/push.js';
import { pageHref, INTEGRATIONS } from '../lib/pages.js';
import { useHydrated } from '../hooks/useHydrated.js';
import { PushToggle } from './PushToggle.js';
import { Select, type SelectOption } from './Select.js';

/**
 * Os assuntos que não são de UF: a NFS-e Nacional e as Notas Técnicas novas. As
 * chaves são as mesmas do PushToggle das páginas deles.
 */
const TOPICS: Record<string, { name: string; of: string; when: string }> = {
  NFSE: {
    name: 'NFS-e Nacional',
    of: 'da NFS-e Nacional',
    when: 'a NFS-e Nacional cair ou voltar',
  },
  NT: {
    name: 'Notas Técnicas novas',
    of: 'de Nota Técnica nova',
    when: 'sair uma Nota Técnica nova',
  },
};

const OPTIONS: readonly SelectOption[] = [
  ...[...ALL_UFS]
    .sort((a, b) => UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR'))
    .map((uf) => ({ value: uf, label: `${UF_INFO[uf].nome} (${uf})` })),
  { value: 'NFSE', label: 'NFS-e Nacional (Sefin e ADN)' },
  { value: 'NT', label: 'Notas Técnicas novas (NF-e, CT-e e outros)' },
];

const KNOWN = new Set(OPTIONS.map((o) => o.value));

/**
 * "Receber alertas", o botão do cabeçalho do protótipo. Abre um painel em que
 * se escolhe o estado (ou a NFS-e Nacional, ou as Notas Técnicas novas) e liga os avisos no navegador ali
 * mesmo, sem precisar achar a página do estado. Quem já tem avisos ligados vê
 * um ponto verde no botão, e o painel abre no primeiro assunto ligado.
 */
export function AlertsMenu() {
  const hydrated = useHydrated();
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const [active, setActive] = useState<string[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const panelId = useId();

  // Os avisos ligados ficam no localStorage: só dá para ler depois de montar.
  useEffect(() => {
    if (!hydrated) return;
    const read = () => setActive(storedUfs().filter((v) => KNOWN.has(v)));
    read();
    window.addEventListener(PUSH_CHANGE_EVENT, read);
    return () => window.removeEventListener(PUSH_CHANGE_EVENT, read);
  }, [hydrated]);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      const target = e.target as Node;
      // A lista do seletor fica dentro do painel; fora dele, fecha.
      if (!rootRef.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    panelRef.current?.focus();
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const toggle = () => {
    if (!open && !choice) setChoice(storedUfs().find((v) => KNOWN.has(v)) ?? '');
    setOpen((v) => !v);
  };

  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };

  const on = active.length > 0;

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={on ? 'Receber alertas (avisos ligados neste navegador)' : 'Receber alertas'}
        className="relative inline-flex h-9 w-9 items-center justify-center gap-2 rounded-[10px] text-sm font-semibold transition-colors hover:brightness-110 lg:w-auto lg:px-3.5"
        style={{ background: 'var(--accent)', color: '#fff' }}
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        <span className="hidden lg:inline">Receber alertas</span>
        {on && (
          <span
            aria-hidden
            className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2"
            style={{ background: 'var(--ok)', borderColor: 'var(--surface)' }}
          />
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="dialog"
          aria-labelledby={titleId}
          tabIndex={-1}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
              e.preventDefault();
              close();
            }
          }}
          className="fixed inset-x-3 top-16 z-30 flex flex-col gap-3 rounded-2xl border p-4 outline-none sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[380px]"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-lift)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id={titleId} className="font-display text-lg font-semibold">
                Receber alertas
              </h2>
              <p className="mt-0.5 text-sm" style={{ color: 'var(--text-dim)' }}>
                Escolha o estado e receba um aviso no navegador quando a SEFAZ dele cair, voltar ou
                entrar em contingência.
              </p>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Fechar"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:opacity-80"
              style={{ background: 'var(--surface)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <Select
            label="Assunto"
            value={choice}
            options={OPTIONS}
            onChange={setChoice}
            placeholder="Escolha o estado ou o assunto"
          />

          {TOPICS[choice] ? (
            <PushToggle
              key={choice}
              topic={choice}
              of={TOPICS[choice].of}
              when={TOPICS[choice].when}
            />
          ) : choice ? (
            <PushToggle key={choice} uf={choice} />
          ) : null}

          {on && (
            <p className="text-xs" style={{ color: 'var(--text-dim)' }}>
              Ligados neste navegador: {active.map((v) => TOPICS[v]?.name ?? v).join(', ')}.
            </p>
          )}

          <p
            className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-3 text-xs"
            style={{ color: 'var(--text-dim)' }}
          >
            <span className="inline-flex items-center gap-1.5">
              <Rss className="h-3.5 w-3.5" aria-hidden="true" />
              Prefere RSS?
            </span>
            <a
              href={`${import.meta.env.BASE_URL}feed.xml`}
              className="font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
            >
              Feed das ocorrências
            </a>
            <a
              href={`${pageHref(INTEGRATIONS)}#rss`}
              className="font-semibold hover:underline"
              style={{ color: 'var(--link)' }}
              onClick={() => setOpen(false)}
            >
              Outras formas de acompanhar
            </a>
          </p>
        </div>
      )}
    </div>
  );
}
