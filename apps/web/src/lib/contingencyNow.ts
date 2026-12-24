import type { DocumentType, UF } from '@monitor-sefaz/catalog';
import type { ServiceStatusDTO } from '@monitor-sefaz/contracts';
import { authorizerLabel, DOC_LABEL } from './labels.js';
import { DOCUMENTS, svcOf } from './ufFacts.js';

/** "NF-e/SP pelo SVC-AN"; sem `withUf`, "NF-e pelo SVC-AN". Documento sem SVC sai só com o nome. */
function contingencyName(service: ServiceStatusDTO, withUf: boolean): string {
  const name = DOC_LABEL[service.document] ?? service.document;
  const svc = svcOf(service.document as DocumentType, service.uf as UF);
  return `${withUf ? `${name}/${service.uf}` : name}${svc ? ` pelo ${authorizerLabel(svc)}` : ''}`;
}

/**
 * Os serviços em contingência na leitura, para o topo das páginas: estão no ar, mas quem emite
 * precisa mudar o emissor. Na ordem dos documentos e depois por UF.
 */
export function contingencyNames(services: readonly ServiceStatusDTO[], withUf = true): string[] {
  const rank = (s: ServiceStatusDTO) => DOCUMENTS.indexOf(s.document as DocumentType);
  return services
    .filter((s) => s.state === 'CONTINGENCY')
    .sort((a, b) => rank(a) - rank(b) || a.uf.localeCompare(b.uf))
    .map((s) => contingencyName(s, withUf));
}
