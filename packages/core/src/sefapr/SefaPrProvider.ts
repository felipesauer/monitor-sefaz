import { DocumentType } from '@monitor-sefaz/catalog';
import { SefaPrParser, type SefaPrAuthorizerStatus } from './SefaPrParser.js';

/** Transporte HTTP injetável: recebe a URL e devolve o corpo da resposta. */
export type SefaPrFetcher = (url: string) => Promise<string>;

/** Endereço da API pública do Monitor Nacional DF-e, da SEFA-PR. */
export const SEFAPR_STATUS_URL = 'https://monitornacionaldfe.com.br/api/status';

/**
 * Documentos que esta fonte lê. Só os que têm autorizador próprio sem outra
 * fonte pública: o BP-e de MG, MS, MT, PR e SP e a NF3e de MG e PR.
 */
export const SEFAPR_DOCUMENTS: Partial<Record<DocumentType, string>> = {
  [DocumentType.BPe]: 'BPE',
  [DocumentType.NF3e]: 'NF3E',
};

const PRODUCTION = 1;

/**
 * Cliente da API do Monitor Nacional DF-e, iniciativa da SEFA-PR que consulta o
 * webservice de status de cada autorizador a cada minuto, com certificado próprio,
 * e publica o resultado sem autenticação. Faz uma requisição por documento, sem
 * novas tentativas: quando a API está fora, a fonte fica de fora daquela rodada.
 */
export class SefaPrProvider {
  private readonly parser = new SefaPrParser();

  constructor(
    private readonly fetcher: SefaPrFetcher,
    private readonly baseUrl: string = SEFAPR_STATUS_URL
  ) {}

  public supportedDocuments(): DocumentType[] {
    return Object.keys(SEFAPR_DOCUMENTS) as DocumentType[];
  }

  public async fetch(document: DocumentType): Promise<SefaPrAuthorizerStatus[]> {
    const code = SEFAPR_DOCUMENTS[document];
    if (!code) {
      throw new Error(`a SEFA-PR não é fonte do documento ${document}`);
    }
    const json = await this.fetcher(`${this.baseUrl}?document=${code}&environment=${PRODUCTION}`);
    return this.parser.parse(json, code, PRODUCTION);
  }
}
