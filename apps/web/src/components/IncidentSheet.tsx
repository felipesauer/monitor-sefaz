import type { ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { ButtonLink } from './ButtonLink.js';
import { CopyLinkButton } from './CopyLinkButton.js';

/** As partes do registro de uma ocorrência que a SEFAZ e a NFS-e Nacional dividem. */

export const sheetCard = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
export const sheetDim = { color: 'var(--text-dim)' };
// No papel tudo fica mais junto: a ressalva sai na mesma folha dos dados.
export const sheetCardClass = 'rounded-2xl border p-5 sm:p-6 print:p-4';

/** Uma linha da ficha: o nome do dado e o valor, com uma explicação curta se precisar. */
export function Field({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 border-t py-3 first:border-t-0 first:pt-0 last:pb-0 print:grid-cols-[11rem_minmax(0,1fr)] print:py-1.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-sm" style={sheetDim}>
        {label}
      </dt>
      <dd className="min-w-0 text-[15px] font-semibold">
        {children}
        {note && (
          <span className="mt-0.5 block text-sm font-normal" style={sheetDim}>
            {note}
          </span>
        )}
      </dd>
    </div>
  );
}

/** Imprimir, copiar o link e voltar à lista. Fica fora do papel. */
export function SheetActions({
  href,
  listHref,
  listLabel,
}: {
  href: string;
  listHref: string;
  listLabel: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors hover:brightness-95"
        style={{ background: 'var(--accent)', color: '#fff' }}
      >
        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
        Imprimir ou salvar em PDF
      </button>
      <CopyLinkButton href={href} />
      <ButtonLink href={listHref}>{listLabel}</ButtonLink>
    </div>
  );
}

/** O cartão do registro que não dá para mostrar: o que houve e o caminho para a lista. */
export function SheetMissing({
  title,
  text,
  listHref,
  listLabel,
}: {
  title: string;
  text: string;
  listHref: string;
  listLabel: string;
}) {
  return (
    <section className={`${sheetCardClass} flex flex-col items-start gap-3`} style={sheetCard}>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-sm" style={sheetDim}>
        {text}
      </p>
      <ButtonLink href={listHref}>{listLabel}</ButtonLink>
    </section>
  );
}

/** A ressalva do que o registro é, com os itens (`<li>`) de cada fonte e o endereço no papel. */
export function SheetDisclaimer({ href, children }: { href: string; children: ReactNode }) {
  return (
    <section
      aria-labelledby="ressalva-title"
      className={`${sheetCardClass} break-inside-avoid`}
      style={sheetCard}
    >
      <h2 id="ressalva-title" className="mb-2 text-lg font-semibold">
        Isto não é um documento oficial
      </h2>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">{children}</ul>
      <p className="mt-3 hidden break-all text-sm print:block">
        Endereço deste registro: {new URL(href, window.location.href).href}
      </p>
    </section>
  );
}
