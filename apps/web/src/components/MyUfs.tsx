import { useState } from 'react';
import { ALL_UFS, UF_INFO, type UF } from '@monitor-sefaz/catalog';

const BY_NAME = [...ALL_UFS].sort((a, b) =>
  UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR')
);

const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

interface MyUfsProps {
  /** Os estados escolhidos; vazio quer dizer todos. */
  selected: readonly UF[];
  onChange: (ufs: readonly UF[]) => void;
}

/** O botão "Meus estados", que abre a lista para marcar os que a página deve mostrar. */
export function MyUfsPicker({ selected, onChange }: MyUfsProps) {
  const count = selected.length;
  // As 27 opções só existem com a lista aberta: fechada, pesariam no HTML da home.
  const [open, setOpen] = useState(false);
  // Os já escolhidos primeiro, na ordem de quando a lista abriu: marcar não muda nada de lugar.
  const [order, setOrder] = useState(BY_NAME);
  return (
    <details
      // No celular, a lista abre a partir da barra de botões: a partir deste, sairia da tela.
      className="sm:relative"
      open={open}
      onToggle={(e) => {
        const opened = e.currentTarget.open;
        setOpen(opened);
        if (opened) {
          setOrder([
            ...BY_NAME.filter((uf) => selected.includes(uf)),
            ...BY_NAME.filter((uf) => !selected.includes(uf)),
          ]);
        }
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        setOpen(false);
        e.currentTarget.querySelector('summary')?.focus();
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <summary
        className="cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold"
        style={
          count > 0
            ? { borderColor: 'var(--accent)', color: 'var(--text)' }
            : { color: 'var(--text-dim)' }
        }
      >
        Meus estados{count > 0 ? ` (${count})` : ''}
      </summary>
      {open && (
        <fieldset
          // Com foco possível, um clique na barra de rolagem não conta como sair da lista.
          tabIndex={-1}
          className="absolute left-0 top-full z-20 mt-1.5 max-h-80 w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-[10px] border p-2 text-sm sm:left-auto sm:right-0"
          style={{ background: 'var(--surface)', boxShadow: 'var(--shadow-lift)' }}
        >
          <legend className="sr-only">Estados que a página deve mostrar</legend>
          {order.map((uf) => (
            <label
              key={uf}
              className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2 hover:bg-[var(--surface-2)]"
            >
              <input
                type="checkbox"
                checked={selected.includes(uf)}
                onChange={(e) =>
                  onChange(e.target.checked ? [...selected, uf] : selected.filter((u) => u !== uf))
                }
              />
              {UF_INFO[uf].nome} ({uf})
            </label>
          ))}
        </fieldset>
      )}
    </details>
  );
}

/** Diz que a lista está filtrada, e que o resto da página não. Sem escolha, nada aparece. */
export function MyUfsNote({ selected, onChange }: Partial<MyUfsProps>) {
  if (!selected?.length) return null;
  return (
    <p className="text-sm" style={{ color: 'var(--text-dim)' }}>
      Mostrando só {list.format(selected)}. O topo, o mapa e as ocorrências são do país todo.
      {onChange && (
        <>
          {' '}
          <button
            type="button"
            className="font-semibold underline"
            style={{ color: 'var(--link)' }}
            onClick={() => onChange([])}
          >
            Mostrar todos os estados
          </button>
        </>
      )}
    </p>
  );
}
