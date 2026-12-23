import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { Printer } from 'lucide-react';
import { ButtonLink } from '../components/ButtonLink.js';
import { CopyLinkButton } from '../components/CopyLinkButton.js';
import { Footer } from '../components/Footer.js';
import { Header } from '../components/Header.js';
import { LoadNotice } from '../components/LoadNotice.js';
import { PageHero } from '../components/PageHero.js';
import { STATE_PHRASE } from '../components/serviceState.js';
import { SkeletonLines } from '../components/Skeleton.js';
import { useIncidentArchive } from '../hooks/useStatus.js';
import { useTheme } from '../hooks/useTheme.js';
import { recordedArchive } from '../lib/incidentArchive.js';
import {
  findIncident,
  incidentHref,
  INCIDENT_PAGE_TITLE,
  incidentParts,
  startsAtArchiveEdge,
} from '../lib/incidentRecord.js';
import { incidentsFromArchive } from '../lib/incidents.js';
import { AUTHORIZER_NAME, authorizerLabel, DOC_LABEL, UF_NAME } from '../lib/labels.js';
import { HOME, INCIDENTS, pageHref } from '../lib/pages.js';
import { missingFileText } from '../lib/selfHost.js';
import { SOURCE_LABEL } from '../lib/sources.js';
import { formatDateTime, formatDuration, formatFullDate } from '../lib/time.js';

const card = { background: 'var(--surface)', boxShadow: 'var(--shadow)' };
const dim = { color: 'var(--text-dim)' };
// No papel tudo fica mais junto: a ressalva sai na mesma folha dos dados.
const cardClass = 'rounded-2xl border p-5 sm:p-6 print:p-4';

const listFmt = new Intl.ListFormat('pt-BR', { type: 'conjunction' });

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const ufName = (uf: string): string => `${UF_NAME[uf] ?? uf} (${uf})`;

function onHashChange(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

/** O identificador no `#` do endereço; `null` no HTML pré-renderizado, que não o conhece. */
function useIncidentId(): string | null {
  return useSyncExternalStore(
    onHashChange,
    () => window.location.hash.slice(1),
    () => null
  );
}

/** Uma linha da ficha: o nome do dado e o valor, com uma explicação curta se precisar. */
function Field({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 border-t py-3 first:border-t-0 first:pt-0 last:pb-0 print:grid-cols-[11rem_minmax(0,1fr)] print:py-1.5 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <dt className="text-sm" style={dim}>
        {label}
      </dt>
      <dd className="min-w-0 text-[15px] font-semibold">
        {children}
        {note && (
          <span className="mt-0.5 block text-sm font-normal" style={dim}>
            {note}
          </span>
        )}
      </dd>
    </div>
  );
}

/**
 * O registro de uma ocorrência, para quem precisa mostrar por que emitiu em contingência:
 * um endereço por ocorrência (`/ocorrencia/#CTe-MT-20261215T1605Z`), com os dados do
 * arquivo de 90 dias, a ressalva do que ele é e uma versão de impressão.
 */
export function IncidentPage() {
  const { toggle } = useTheme();
  const id = useIncidentId();
  const archive = useIncidentArchive();
  const file = recordedArchive(archive.data);
  const incidents = useMemo(() => (file ? incidentsFromArchive(file) : []), [file]);
  const incident = id ? findIncident(incidents, id) : undefined;
  const parts = useMemo(
    () => (file && incident ? incidentParts(file, incident) : []),
    [file, incident]
  );

  const doc = incident && (DOC_LABEL[incident.document] ?? incident.document);
  const authorizer = incident && authorizerLabel(incident.authorizer);
  // O navegador sugere o título como nome do PDF.
  const title = incident
    ? `Ocorrência ${doc} ${authorizer} ${formatFullDate(incident.start).replaceAll('/', '-')} | Monitor SEFAZ`
    : INCIDENT_PAGE_TITLE;
  useEffect(() => {
    document.title = title;
  }, [title]);

  // Uma ocorrência que acabou de começar pode ainda não estar na cópia guardada do
  // arquivo: só diz que ela não existe depois de ler de novo.
  const loading =
    id === null ||
    (id !== '' && !incident && !archive.isError && (!archive.data || archive.isFetching));
  const readAt = file ? Date.parse(file.updatedAt) : 0;

  return (
    <div className="print-sheet" style={{ minHeight: '100vh' }}>
      <Header homeHref={pageHref(HOME)} onToggleTheme={toggle} />

      <PageHero
        eyebrow="Registro de ocorrência"
        title={
          incident ? `Registro de ocorrência: ${doc}, ${authorizer}` : 'Registro de ocorrência'
        }
        width="max-w-3xl"
        intro="O que o Monitor SEFAZ registrou sobre uma queda ou instabilidade: quando começou, quando voltou e quanto durou."
      />

      <main
        id="conteudo"
        tabIndex={-1}
        className="scroll-mt-28 mx-auto flex max-w-3xl flex-col gap-5 px-4 py-6 print:block print:space-y-3 print:p-0"
      >
        <LoadNotice query={archive} what="as ocorrências" className="print:hidden" />

        {loading && (
          <section className={`${cardClass} min-h-[70vh]`} style={card}>
            <SkeletonLines lines={7} label="Carregando a ocorrência…" />
          </section>
        )}

        {!loading && !incident && (id === '' || archive.data) && (
          <section className={`${cardClass} flex flex-col items-start gap-3`} style={card}>
            <h2 className="text-lg font-semibold">
              {id === ''
                ? 'Nenhuma ocorrência escolhida'
                : file
                  ? 'Esta ocorrência não está no registro'
                  : 'As ocorrências não estão disponíveis'}
            </h2>
            <p className="text-sm" style={dim}>
              {id === ''
                ? 'Este endereço mostra uma ocorrência por vez. Abra a lista e escolha uma em “Ver registro”.'
                : file
                  ? 'Ela saiu dos 90 dias que o monitor guarda, ou o link está errado.'
                  : missingFileText(
                      'As ocorrências não estão disponíveis',
                      'O arquivo de ocorrências começa a ser gravado na próxima coleta.'
                    )}
            </p>
            <ButtonLink href={pageHref(INCIDENTS)}>
              Ver as ocorrências dos últimos 90 dias
            </ButtonLink>
          </section>
        )}

        {file && incident && (
          <>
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
              <CopyLinkButton href={incidentHref(incident)} />
              <ButtonLink href={pageHref(INCIDENTS)}>Todas as ocorrências</ButtonLink>
            </div>

            <section aria-labelledby="dados-title" className={cardClass} style={card}>
              <h2 id="dados-title" className="mb-4 text-lg font-semibold">
                Dados da ocorrência
              </h2>
              <dl>
                <Field label="Serviço">{doc}</Field>
                <Field label={incident.ufs.length === 1 ? 'Estado' : 'Estados'}>
                  {listFmt.format(incident.ufs.map(ufName))}
                </Field>
                <Field label="Autorizador" note={AUTHORIZER_NAME[incident.authorizer]}>
                  {authorizer}
                </Field>
                <Field
                  label="Tipo"
                  note={
                    incident.state === 'DOWN'
                      ? 'É a pior situação lida: em parte do tempo pode ter havido só instabilidade.'
                      : undefined
                  }
                >
                  {capitalize(STATE_PHRASE[incident.state])}
                </Field>
                <Field label="Início">{formatDateTime(incident.start)}</Field>
                <Field label="Fim">
                  {incident.end === null
                    ? `Em andamento: não tinha voltado na leitura de ${formatDateTime(readAt)}`
                    : formatDateTime(incident.end)}
                </Field>
                <Field label="Duração">
                  {incident.end === null
                    ? `${formatDuration(readAt - incident.start)} até essa leitura`
                    : formatDuration(incident.end - incident.start)}
                </Field>
                <Field
                  label="Fonte"
                  note={`O monitor lê páginas públicas de disponibilidade: ${listFmt.format(Object.values(SOURCE_LABEL))}. O registro não guarda qual delas deu cada leitura.`}
                >
                  Monitor SEFAZ
                </Field>
                <Field label="Última leitura do monitor">{formatDateTime(readAt)}</Field>
              </dl>
              {startsAtArchiveEdge(file, incident) && (
                <p className="mt-4 text-sm">
                  <strong>Atenção:</strong> o registro do monitor começa em{' '}
                  {formatDateTime(Date.parse(file.since))}. Esta ocorrência pode ter começado antes
                  do início mostrado aqui.
                </p>
              )}
            </section>

            {parts.length > 1 && (
              <section aria-labelledby="trechos-title" className={cardClass} style={card}>
                <h2 id="trechos-title" className="text-lg font-semibold">
                  Horários de cada estado
                </h2>
                <p className="mb-3 mt-1 text-sm" style={dim}>
                  Serviços do mesmo autorizador que caíram juntos formam uma ocorrência só. Aqui
                  está cada trecho, com o horário do estado.
                </p>
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead style={dim}>
                      <tr>
                        {['Estado', 'Tipo', 'Início', 'Fim', 'Duração'].map((h) => (
                          <th key={h} scope="col" className="py-1.5 pr-2 font-semibold last:pr-0">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {parts.map((p) => (
                        <tr
                          key={`${p.uf}-${p.start}`}
                          className="break-inside-avoid border-t align-top"
                        >
                          <th scope="row" className="py-2 pr-2 font-semibold">
                            {p.uf}
                          </th>
                          <td className="py-2 pr-2">{capitalize(STATE_PHRASE[p.state])}</td>
                          <td className="py-2 pr-2">{formatDateTime(p.start)}</td>
                          <td className="py-2 pr-2">
                            {p.end === null ? 'Em andamento' : formatDateTime(p.end)}
                          </td>
                          <td className="py-2">{formatDuration((p.end ?? readAt) - p.start)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section
              aria-labelledby="ressalva-title"
              className={`${cardClass} break-inside-avoid`}
              style={card}
            >
              <h2 id="ressalva-title" className="mb-2 text-lg font-semibold">
                Isto não é um documento oficial
              </h2>
              <ul className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
                <li>
                  É o registro de um monitor independente, sem vínculo com a SEFAZ nem com a Receita
                  Federal. Confirme com a sua contabilidade o que vale como justificativa.
                </li>
                <li>
                  Os horários são de Brasília. A coleta é feita de 5 em 5 minutos: o início é a
                  primeira leitura com problema e o fim é a primeira leitura normal. Cada um pode
                  estar até 5 minutos depois do que aconteceu, ou mais, se uma coleta atrasou ou
                  falhou.
                </li>
                <li>
                  O registro guarda quedas e instabilidades. Ele não diz se a SEFAZ ativou a
                  contingência.
                </li>
                <li>
                  O link vale enquanto a ocorrência estiver nos 90 dias que o monitor guarda. Para
                  ter o registro depois disso, salve em PDF.
                </li>
              </ul>
              <p className="mt-3 hidden break-all text-sm print:block">
                Endereço deste registro:{' '}
                {new URL(incidentHref(incident), window.location.href).href}
              </p>
            </section>
          </>
        )}
      </main>

      <Footer />
    </div>
  );
}
