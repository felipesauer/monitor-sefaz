import { useState } from 'react';
import { ArrowUpRight, ChevronRight, Rss } from 'lucide-react';
import type { ClassTribChangeDTO, ClassTribFileDTO } from '@monitor-sefaz/contracts';
import { CLASS_TRIB_PAGE_URL } from '@monitor-sefaz/contracts/lite';
import { useClassTrib } from '../hooks/useStatus.js';
import { TOPIC_FEEDS } from '../lib/feedPaths.js';
import { formatDateTime, formatFullDate } from '../lib/time.js';
import { LoadNotice } from './LoadNotice.js';
import { collectedFileHref } from '../lib/selfHost.js';

const dim = { color: 'var(--text-dim)' };

/** Quantas leituras com mudança aparecem, e quantos códigos de cada uma antes do botão. */
const CHANGES_SHOWN = 5;
const CODES_SHOWN = 8;

const plural = (n: number, one: string, many: string): string[] =>
  n === 0 ? [] : [`${n} ${n === 1 ? one : many}`];

function Change({ change, open }: { change: ClassTribChangeDTO; open: boolean }) {
  const [all, setAll] = useState(false);
  const rows = [
    ...change.added.map((r) => ({ ...r, kind: 'Entrou', what: [] as string[] })),
    ...change.removed.map((r) => ({ ...r, kind: 'Saiu', what: [] as string[] })),
    ...change.changed.map((r) => ({ ...r, kind: 'Mudou' })),
  ];
  const shown = all ? rows : rows.slice(0, CODES_SHOWN);
  const counts = [
    ...plural(change.added.length, 'entrou', 'entraram'),
    ...plural(change.removed.length, 'saiu', 'saíram'),
    ...plural(change.changed.length, 'mudou', 'mudaram'),
  ].join(', ');
  return (
    <details className="group min-w-0 border-t pt-2" open={open}>
      <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="h-4 w-4 shrink-0 transition-transform group-open:rotate-90"
          aria-hidden="true"
        />
        <span>
          {formatFullDate(Date.parse(change.readAt))}: {counts}
        </span>
      </summary>
      <ul className="flex flex-col gap-3 pb-2 pt-1 text-sm">
        {shown.map((row) => (
          <li key={row.code} className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
            <span>
              <span className="font-semibold">{row.kind}</span>{' '}
              <span className="font-mono font-bold">
                {row.code.length === 3 ? `CST ${row.code}` : row.code}
              </span>
            </span>
            <span className="leading-snug" style={dim}>
              {row.name}
            </span>
            {row.what.length > 0 && (
              <ul className="list-disc pl-5 leading-snug">
                {row.what.map((what) => (
                  <li key={what}>{what}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      {rows.length > shown.length && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mb-2 inline-flex min-h-8 items-center rounded-lg border px-3 py-1.5 text-xs font-semibold"
        >
          Mostrar os outros {rows.length - shown.length}
        </button>
      )}
    </details>
  );
}

/** Sem mudança guardada, diz desde quando não houve nenhuma. */
function Changes({ file }: { file: ClassTribFileDTO }) {
  if (file.changes.length === 0) {
    return (
      <p className="text-sm leading-relaxed">
        Nenhuma mudança desde a primeira leitura
        {file.since ? `, em ${formatFullDate(Date.parse(file.since))}` : ''}.
      </p>
    );
  }
  return (
    <div className="flex flex-col">
      {file.changes.slice(0, CHANGES_SHOWN).map((change, i) => (
        <Change key={change.readAt} change={change} open={i === 0} />
      ))}
    </div>
  );
}

/**
 * As últimas mudanças da tabela oficial de cClassTrib do IBS e da CBS, que a coleta lê uma
 * vez por dia. Sem o arquivo (antes da primeira leitura, ou numa instalação própria), não
 * desenha nada.
 */
export function ClassTribCard() {
  const query = useClassTrib();
  const file = query.data;
  if (!query.isError && !file?.readAt) return null;
  return (
    <section
      aria-labelledby="cclasstrib"
      className="flex min-w-0 flex-col gap-3 rounded-2xl border p-5 sm:p-6"
      style={{ background: 'var(--surface)', boxShadow: 'var(--shadow)' }}
    >
      <h2 id="cclasstrib" className="text-xl font-semibold">
        Tabela cClassTrib
      </h2>
      <p className="text-sm leading-relaxed" style={dim}>
        Os códigos de classificação tributária do IBS e da CBS que vão no XML, e o que mudou neles.
      </p>
      <LoadNotice query={query} what="as mudanças da tabela" />
      {file?.readAt && (
        <>
          <Changes file={file} />
          <p className="text-xs leading-relaxed" style={dim}>
            Última leitura: {formatDateTime(Date.parse(file.readAt))} (Brasília).
            {file.failures > 0 && ' A tentativa seguinte falhou e vai ser repetida.'} A leitura é
            automática, uma vez por dia. Vale a tabela oficial.
          </p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <a
          href={CLASS_TRIB_PAGE_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
        >
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          Ver a tabela oficial
        </a>
        <a
          href={collectedFileHref(TOPIC_FEEDS.classTrib.path)}
          className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold"
        >
          <Rss className="h-3.5 w-3.5" aria-hidden="true" />
          RSS das mudanças
        </a>
      </div>
    </section>
  );
}
