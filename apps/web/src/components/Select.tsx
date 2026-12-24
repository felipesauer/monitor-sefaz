import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

export interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps {
  /** Texto do rótulo, mostrado acima do campo (ou só para leitores de tela, com `hideLabel`). */
  label: string;
  hideLabel?: boolean;
  value: string;
  options: readonly SelectOption[];
  onChange: (value: string) => void;
  /** Texto do botão quando o valor não está nas opções (ex.: "Mais"). */
  placeholder?: string;
  /** Variante compacta, para dentro de um grupo de botões (o "Mais" da home). */
  compact?: boolean;
  /** Estilo do botão quando há um valor escolhido (o "aceso" do grupo). */
  activeStyle?: CSSProperties;
  className?: string;
}

/** Até quanto tempo depois da última letra a próxima continua o mesmo nome. */
const TYPING_MS = 600;

/**
 * Seletor com a cara do site, no lugar do `<select>` nativo: botão com seta,
 * lista em cartão com a opção escolhida marcada. Segue o padrão "combobox só
 * de seleção" da WAI-ARIA: setas, Home/End, Enter/Espaço, Esc e busca pelo
 * começo do nome funcionam pelo teclado, e a lista fecha ao clicar fora. O
 * espaço no meio de um nome digitado ("rio grande") faz parte da busca.
 */
export function Select({
  label,
  hideLabel,
  value,
  options,
  onChange,
  placeholder,
  compact,
  activeStyle,
  className = '',
}: SelectProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-opt-${i}`;
  const [open, setOpen] = useState(false);
  const selected = options.findIndex((o) => o.value === value);
  const [active, setActive] = useState(Math.max(selected, 0));
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: '', at: 0 });

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`#${CSS.escape(optionId(active))}`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  const openList = () => {
    setActive(Math.max(selected, 0));
    setOpen(true);
  };
  const pick = (i: number) => {
    const opt = options[i];
    if (opt) onChange(opt.value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const last = options.length - 1;
    const move = (i: number) => {
      e.preventDefault();
      if (!open) openList();
      setActive(Math.min(Math.max(i, 0), last));
    };
    const now = Date.now();
    const recent = now - typed.current.at < TYPING_MS ? typed.current.text : '';
    const typing = e.key.length === 1 && (e.key !== ' ' || recent !== '');
    // Outra tecla encerra a busca: o espaço depois de uma seta volta a confirmar.
    if (!typing) typed.current = { text: '', at: 0 };
    switch (typing ? 'text' : e.key) {
      case 'ArrowDown':
        return open ? move(active + 1) : move(Math.max(selected, 0));
      case 'ArrowUp':
        return open ? move(active - 1) : move(Math.max(selected, 0));
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (open) pick(active);
        else openList();
        return;
      case 'Escape':
        if (open) {
          e.preventDefault();
          setOpen(false);
        }
        return;
      case 'Tab':
        if (open) pick(active);
        return;
      default: {
        if (!typing || e.ctrlKey || e.metaKey || e.altKey) return;
        // Sem isto, o espaço rolaria a página quando nenhum nome bate com o texto.
        if (e.key === ' ') e.preventDefault();
        const text = recent + e.key;
        typed.current = { text, at: now };
        const norm = (s: string) =>
          s
            .normalize('NFD')
            .replace(/\p{Diacritic}/gu, '')
            .toLowerCase();
        const hit = options.findIndex((o) => norm(o.label).startsWith(norm(text)));
        if (hit >= 0) move(hit);
      }
    }
  };

  const current = options[selected];
  const isActive = Boolean(activeStyle && current);
  const box = compact
    ? 'rounded-[7px] px-2.5 py-1.5'
    : 'w-full min-w-0 sm:min-w-[11rem] rounded-lg border px-3 py-2 text-sm font-medium';

  return (
    <div ref={rootRef} className={`relative flex min-w-0 flex-col gap-1 ${className}`}>
      <span
        id={labelId}
        className={hideLabel ? 'sr-only' : 'text-xs font-semibold'}
        style={hideLabel ? undefined : { color: 'var(--text-dim)' }}
      >
        {label}
      </span>
      <div
        ref={buttonRef}
        role="combobox"
        tabIndex={0}
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-expanded={open}
        aria-activedescendant={open ? optionId(active) : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
        className={`flex cursor-pointer items-center justify-between gap-2 transition-colors outline-none select-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${box}`}
        style={
          compact
            ? isActive
              ? activeStyle
              : { color: 'var(--text-dim)' }
            : {
                background: 'var(--surface)',
                borderColor: open ? 'var(--accent)' : 'var(--border)',
                color: 'var(--text)',
                boxShadow: 'var(--shadow)',
              }
        }
      >
        <span className="truncate">{current?.label ?? placeholder ?? ''}</span>
        <ChevronDown
          aria-hidden
          size={compact ? 14 : 16}
          className="shrink-0 transition-transform"
          style={{
            color: 'var(--text-dim)',
            transform: open ? 'rotate(180deg)' : undefined,
          }}
        />
      </div>
      <ul
        ref={listRef}
        id={listId}
        role="listbox"
        aria-labelledby={labelId}
        hidden={!open}
        className="absolute top-full right-0 z-30 mt-1.5 max-h-72 min-w-full overflow-auto rounded-xl border p-1 text-sm font-medium"
        style={{
          background: 'var(--surface)',
          boxShadow: 'var(--shadow-lift)',
          color: 'var(--text)',
          left: compact ? 'auto' : 0,
        }}
      >
        {options.map((o, i) => (
          <li
            key={o.value}
            id={optionId(i)}
            role="option"
            aria-selected={i === selected}
            onPointerEnter={() => setActive(i)}
            onClick={() => pick(i)}
            className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 whitespace-nowrap"
            style={i === active ? { background: 'var(--surface-2)' } : undefined}
          >
            {o.label}
            <Check
              aria-hidden
              size={14}
              className="shrink-0"
              style={{ color: 'var(--link)', visibility: i === selected ? 'visible' : 'hidden' }}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
