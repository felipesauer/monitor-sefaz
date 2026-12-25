import { useId, useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { ALL_UFS, UF_INFO } from '@monitor-sefaz/catalog';
import { useNfseMunicipalities } from '../hooks/useStatus.js';
import { useUrlFilter, useUrlText } from '../hooks/useUrlFilter.js';
import {
  ADHESION_PAGE,
  LIST_STALE_MS,
  MAX_RESULTS,
  MIN_QUERY,
  NFSE_FAQ,
  buildMunicipalityIndex,
  formatListDay,
  operationInfo,
  searchMunicipalities,
  searchText,
  type Municipality,
} from '../lib/nfseMunicipalities.js';
import { missingFileText } from '../lib/selfHost.js';
import { formatFullDate } from '../lib/time.js';
import { LoadNotice } from './LoadNotice.js';
import { Select } from './Select.js';
import { SkeletonLines } from './Skeleton.js';

const dim = { color: 'var(--text-dim)' };
const link = { color: 'var(--link)' };

const UF_OPTIONS = [
  { value: '', label: 'Todos' },
  ...[...ALL_UFS]
    .sort((a, b) => UF_INFO[a].nome.localeCompare(UF_INFO[b].nome, 'pt-BR'))
    .map((uf) => ({ value: uf, label: `${UF_INFO[uf].nome} (${uf})` })),
];

/** `color` só reforça o que o texto já diz. */
function Answer({ label, color, children }: { label: string; color: string; children: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs" style={dim}>
        {label}
      </dt>
      <dd className="flex items-baseline gap-2 text-sm font-semibold">
        <span
          aria-hidden
          className="color-mark h-2 w-2 shrink-0 rounded-full"
          style={{ background: color }}
        />
        {children}
      </dd>
    </div>
  );
}

function Result({ municipality: m, now }: { municipality: Municipality; now: number }) {
  const operation = operationInfo(m, now);
  return (
    <li className="flex flex-col gap-3 py-4">
      <h3 className="text-base font-semibold">
        {m.name}{' '}
        <span className="font-normal" style={dim}>
          {m.ufName} ({m.uf})
        </span>
      </h3>
      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Answer label="Aderiu ao convênio" color="var(--ok)">
          Sim
        </Answer>
        <Answer label="Em operação" color={operation.operating ? 'var(--ok)' : 'var(--slow)'}>
          {operation.answer}
        </Answer>
        {/* Sem o emissor nacional, vale o sistema da prefeitura: não é problema, então cinza. */}
        <Answer label="Emissor nacional" color={m.status === 'issuer' ? 'var(--ok)' : 'var(--err)'}>
          {m.status === 'issuer' ? 'Habilitado pelo município' : 'Não habilitado pelo município'}
        </Answer>
      </dl>
      {operation.detail && (
        <p className="text-sm" style={dim}>
          {operation.detail}
        </p>
      )}
    </li>
  );
}

/**
 * Busca por município na lista oficial de adesão à NFS-e Nacional: se aderiu, se já
 * opera e desde quando, e se habilitou o emissor nacional. A lista tem uns 45 KB
 * comprimida e só baixa quando a pessoa usa a busca.
 */
export function NfseMunicipalitySearch() {
  const hintId = useId();
  const [wanted, setWanted] = useState(false);
  const [text, setText] = useUrlText('municipio');
  const [uf, setUf] = useUrlFilter<string>('uf', '', ALL_UFS);
  const query = useNfseMunicipalities(wanted || text !== '');
  const file = query.data ?? null;
  const index = useMemo(() => (file ? buildMunicipalityIndex(file) : null), [file]);
  const found = useMemo(
    () => (index ? searchMunicipalities(index, text, uf) : []),
    [index, text, uf]
  );
  const now = Date.now();
  const asked = searchText(text).length >= MIN_QUERY;
  const shown = asked ? found.slice(0, MAX_RESULTS) : [];
  const loading = asked && query.isLoading;

  let message = '';
  if (asked && file) {
    if (!found.length) {
      message = uf
        ? `Nenhum município com esse nome em ${UF_INFO[uf as keyof typeof UF_INFO].nome}. Confira a escrita ou escolha "Todos" em Estado.`
        : 'Nenhum município com esse nome na lista oficial. Confira a escrita.';
    } else if (found.length > shown.length) {
      message = `${found.length} municípios encontrados. Aqui estão os ${shown.length} primeiros: escreva mais do nome ou escolha o estado.`;
    } else {
      message =
        found.length === 1 ? '1 município encontrado.' : `${found.length} municípios encontrados.`;
    }
  }

  return (
    <section
      id="municipios"
      aria-labelledby="nfse-municipios"
      className="flex scroll-mt-28 flex-col gap-4 rounded-2xl border p-5 sm:p-6"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <div className="flex flex-col gap-1">
        <h2 id="nfse-municipios" className="text-xl font-semibold">
          O seu município já usa a NFS-e Nacional?
        </h2>
        <p id={hintId} className="text-sm leading-relaxed" style={dim}>
          Escreva o nome do município, com ou sem acento. Se houver outro com o mesmo nome, escolha
          também o estado.
        </p>
      </div>

      <form
        role="search"
        aria-labelledby="nfse-municipios"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => e.preventDefault()}
      >
        <label className="flex min-w-0 flex-[1_1_16rem] flex-col gap-1">
          <span className="text-xs font-semibold" style={dim}>
            Município
          </span>
          <span
            className="flex items-center gap-2 rounded-lg border px-3 py-2 focus-within:ring-2 focus-within:ring-[var(--accent)]"
            style={{ background: 'var(--surface-2)' }}
          >
            <Search aria-hidden className="h-4 w-4 shrink-0" style={dim} />
            <input
              type="search"
              value={text}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={hintId}
              className="w-full min-w-0 bg-transparent text-base outline-none sm:text-sm"
              style={{ color: 'var(--text)' }}
              onFocus={() => setWanted(true)}
              onChange={(e) => {
                setWanted(true);
                setText(e.target.value);
              }}
            />
          </span>
        </label>
        <Select label="Estado" value={uf} options={UF_OPTIONS} onChange={setUf} />
      </form>

      {/* Sempre no documento: o leitor de tela só anuncia o que muda numa região que já existia. */}
      <div role="status" className={message ? 'text-sm font-medium' : 'sr-only'}>
        {message}
      </div>
      {loading && <SkeletonLines lines={3} label="Carregando a lista de municípios…" />}
      {asked && <LoadNotice query={query} what="a lista de municípios" />}
      {asked && query.isSuccess && !file && (
        <p className="text-sm">
          {missingFileText(
            'A lista de municípios não está disponível',
            'O monitor ainda não leu a lista de municípios. Enquanto isso, consulte a lista oficial, no link abaixo.'
          )}
        </p>
      )}
      {shown.length > 0 && (
        <ul className="divide-y border-y" style={{ borderColor: 'var(--border)' }}>
          {shown.map((m) => (
            <Result key={`${m.uf}:${m.name}`} municipality={m} now={now} />
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 text-sm leading-relaxed" style={dim}>
        <p>
          Aderir é assinar o convênio. O município está em operação quando o convênio está ativo e
          já começou a valer: as notas dele vão para o ambiente nacional, emitidas pelo sistema da
          prefeitura ou pelo emissor nacional.
        </p>
        <p>
          O MEI e, desde 01/11/2026, as micro e pequenas empresas do Simples Nacional têm de emitir
          pelo emissor nacional, mesmo onde o município não o habilitou (
          <a
            href={NFSE_FAQ}
            target="_blank"
            rel="noreferrer"
            className="font-semibold hover:underline"
            style={link}
          >
            perguntas frequentes do gov.br
          </a>
          ).
        </p>
        <p>
          {file
            ? `Fonte: lista oficial de municípios conveniados de ${formatListDay(file.listDate)}, conferida pelo monitor em ${formatFullDate(Date.parse(file.checkedAt))}. Os acentos dos nomes vêm da tabela de municípios do mesmo portal.`
            : 'Fonte: lista oficial de municípios conveniados.'}{' '}
          <a
            href={ADHESION_PAGE}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-semibold hover:underline"
            style={link}
          >
            Ver a lista em gov.br/nfse
            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          </a>
        </p>
        {file && now - Date.parse(file.checkedAt) > LIST_STALE_MS && (
          <p style={{ color: 'var(--text)' }}>
            O monitor não consegue conferir a lista desde{' '}
            {formatFullDate(Date.parse(file.checkedAt))}: ela pode ter mudado.
          </p>
        )}
      </div>
    </section>
  );
}
