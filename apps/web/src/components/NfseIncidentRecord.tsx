import { useEffect, type ComponentType, type ReactNode } from 'react';
import { useNfse } from '../hooks/useStatus.js';
import {
  findNfseIncident,
  INCIDENT_PAGE_TITLE,
  nfseIncidentHref,
  startsAtNfseEdge,
} from '../lib/incidentRecord.js';
import { shortName } from '../lib/nfse.js';
import { NFSE, pageHref } from '../lib/pages.js';
import { missingFileText } from '../lib/selfHost.js';
import { formatDateTime, formatDuration, formatFullDate } from '../lib/time.js';
import {
  Field,
  SheetActions,
  SheetDisclaimer,
  SheetMissing,
  sheetCard,
  sheetCardClass,
} from './IncidentSheet.js';
import { LoadNotice } from './LoadNotice.js';
import { SkeletonLines } from './Skeleton.js';

const LIST_HREF = `${pageHref(NFSE)}#nfse-quedas`;

/**
 * O registro de uma queda da NFS-e Nacional (`/ocorrencia/#NFSe-sefin-20261215T1605Z`).
 * Sai do `nfse.json`, que guarda 7 dias, e não do arquivo de 90 dias da SEFAZ.
 */
export function NfseIncidentRecord({
  id,
  Page,
}: {
  id: string;
  Page: ComponentType<{ subject?: string; children: ReactNode }>;
}) {
  const nfse = useNfse();
  const file = nfse.data ?? undefined;
  const incident = file && findNfseIncident(file, id);
  const name = incident && shortName(incident);

  // O navegador sugere o título como nome do PDF.
  const title = incident
    ? `Ocorrência NFS-e ${name} ${formatFullDate(Date.parse(incident.start)).replaceAll('/', '-')} | Monitor SEFAZ`
    : INCIDENT_PAGE_TITLE;
  useEffect(() => {
    document.title = title;
  }, [title]);

  // Uma queda nova pode não estar na cópia guardada: só diz que não existe depois de reler.
  const loading = !incident && !nfse.isError && (nfse.data === undefined || nfse.isFetching);
  const start = incident ? Date.parse(incident.start) : 0;
  const end = incident && incident.end !== null ? Date.parse(incident.end) : null;
  const readAt = file ? Date.parse(file.measuredAt) : 0;

  return (
    <Page subject={name && `NFS-e, ${name}`}>
      <LoadNotice query={nfse} what="as quedas da NFS-e Nacional" className="print:hidden" />

      {loading && (
        <section className={`${sheetCardClass} min-h-[70vh]`} style={sheetCard}>
          <SkeletonLines lines={7} label="Carregando a ocorrência…" />
        </section>
      )}

      {!loading && !incident && nfse.data !== undefined && (
        <SheetMissing
          title={
            file
              ? 'Esta queda não está mais no registro'
              : 'As quedas da NFS-e Nacional não estão disponíveis'
          }
          text={
            file
              ? 'O monitor guarda 7 dias das quedas da NFS-e Nacional, e não 90 como as da SEFAZ. Ela saiu desse prazo, ou o link está errado.'
              : missingFileText(
                  'As quedas da NFS-e Nacional não estão disponíveis',
                  'A medição da NFS-e Nacional aparece depois da próxima coleta.'
                )
          }
          listHref={LIST_HREF}
          listLabel="Ver as quedas da NFS-e nos últimos 7 dias"
        />
      )}

      {file && incident && (
        <>
          <SheetActions
            href={nfseIncidentHref(incident)}
            listHref={LIST_HREF}
            listLabel="Todas as quedas da NFS-e"
          />

          <section aria-labelledby="dados-title" className={sheetCardClass} style={sheetCard}>
            <h2 id="dados-title" className="mb-4 text-lg font-semibold">
              Dados da ocorrência
            </h2>
            <dl>
              <Field label="Serviço" note={file.services.find((x) => x.id === incident.id)?.role}>
                NFS-e Nacional, {incident.name}
              </Field>
              <Field label="Tipo">Fora do ar</Field>
              {incident.detail && (
                <Field label="Motivo" note="O erro visto na primeira medição fora do ar.">
                  {incident.detail}
                </Field>
              )}
              <Field label="Início">{formatDateTime(start)}</Field>
              <Field label="Fim">
                {end === null
                  ? `Em andamento: não tinha voltado na medição de ${formatDateTime(readAt)}`
                  : formatDateTime(end)}
              </Field>
              <Field label="Duração">
                {end === null
                  ? `${formatDuration(readAt - start)} até essa medição`
                  : formatDuration(end - start)}
              </Field>
              <Field
                label="Fonte"
                note="O próprio monitor mede: abre a página pública de documentação da API, no mesmo servidor que recebe as notas. Não é um aviso do governo."
              >
                Monitor SEFAZ
              </Field>
              <Field label="Última medição do monitor">{formatDateTime(readAt)}</Field>
            </dl>
            {startsAtNfseEdge(file, incident) && (
              <p className="mt-4 text-sm">
                <strong>Atenção:</strong> o monitor guarda 7 dias de medições da NFS-e Nacional, e
                esta queda está no começo desse prazo. Ela pode ter começado antes do início
                mostrado aqui.
              </p>
            )}
          </section>

          <SheetDisclaimer href={nfseIncidentHref(incident)}>
            <li>
              É o registro de um monitor independente, sem vínculo com o Comitê Gestor da NFS-e nem
              com a Receita Federal. Confirme com a sua contabilidade ou com a prefeitura o que vale
              como justificativa.
            </li>
            <li>
              Os horários são de Brasília. A medição é feita de 5 em 5 minutos: o início é a
              primeira medição fora do ar e o fim é a primeira de volta. Cada um pode estar até 5
              minutos depois do que aconteceu, ou mais, se uma coleta atrasou ou falhou.
            </li>
            <li>
              Conta como queda quando a API fica fora em duas medições seguidas. Uma falha só na
              emissão com certificado digital não aparece aqui, porque o monitor não emite notas.
            </li>
            <li>
              O monitor guarda 7 dias destas quedas, e não 90 como as da SEFAZ. O link para de
              funcionar depois disso: para ter o registro, salve em PDF.
            </li>
          </SheetDisclaimer>
        </>
      )}
    </Page>
  );
}
