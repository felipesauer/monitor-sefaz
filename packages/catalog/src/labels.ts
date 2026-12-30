import { DocumentType } from './types.js';

/** Sigla de exibição de cada documento, na ordem do site e com o hífen como o público espera. */
export const DOC_LABEL: Readonly<Record<DocumentType, string>> = {
  [DocumentType.NFe]: 'NF-e',
  [DocumentType.NFCe]: 'NFC-e',
  [DocumentType.CTe]: 'CT-e',
  [DocumentType.MDFe]: 'MDF-e',
  [DocumentType.DCe]: 'DC-e',
  [DocumentType.BPe]: 'BP-e',
  [DocumentType.NFCom]: 'NFCom',
  [DocumentType.NF3e]: 'NF3e',
};
