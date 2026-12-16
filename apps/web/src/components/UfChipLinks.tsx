import type { UF } from '@monitor-sefaz/catalog';
import type { ServiceStateValue } from '@monitor-sefaz/contracts';
import { UF_NAME } from '../lib/labels.js';
import { pageHref } from '../lib/pages.js';
import { STATE_META } from './serviceState.js';

/**
 * Botões com a bandeira e a sigla de cada UF, que levam à página do estado.
 * Com `stateOf`, cada um ganha a bolinha do pior estado da UF agora, como os
 * "outros estados" do protótipo.
 */
export function UfChipLinks({
  ufs,
  label,
  stateOf,
}: {
  ufs: readonly UF[];
  label: string;
  stateOf?: (uf: UF) => ServiceStateValue | undefined;
}) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={label}>
      {ufs.map((uf) => (
        <li key={uf}>
          <a
            href={pageHref({ kind: 'uf', uf })}
            title={`Status da SEFAZ-${uf} (${UF_NAME[uf] ?? uf})${stateOf ? `: ${stateLabel(stateOf(uf))}` : ''}`}
            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors hover:brightness-95"
            style={{
              background: 'var(--surface)',
              color: 'var(--text)',
              borderColor: 'var(--border)',
            }}
          >
            <img
              src={`${import.meta.env.BASE_URL}flags/${uf.toLowerCase()}.png`}
              alt=""
              width={16}
              height={11}
              loading="lazy"
              className="h-[11px] w-4 rounded-[2px] object-cover"
            />
            <span className="font-mono">{uf}</span>
            {stateOf && <StateDot state={stateOf(uf)} />}
          </a>
        </li>
      ))}
    </ul>
  );
}

const stateLabel = (state: ServiceStateValue | undefined): string =>
  state ? STATE_META[state].label : 'carregando';

function StateDot({ state }: { state: ServiceStateValue | undefined }) {
  return (
    <span
      className="h-2 w-2 shrink-0 rounded-full"
      style={{ background: state ? STATE_META[state].color : 'var(--border)' }}
      aria-hidden="true"
    />
  );
}
