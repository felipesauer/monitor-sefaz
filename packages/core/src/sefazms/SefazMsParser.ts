import { DocumentType } from '@monitor-sefaz/catalog';
import { ServiceState } from '../domain/types.js';

/** O status de serviço de um documento, como a página da SEFAZ-MS publica. */
export interface SefazMsServiceStatus {
  readonly document: DocumentType;
  /** `null` quando a página não tem leitura ou usa uma cor nova. */
  readonly state: ServiceState | null;
  /** Quando a SEFAZ-MS consultou o webservice (ISO 8601). */
  readonly checkedAt: string;
}

/** Os modelos da página que o monitor lê, pelo nome que ela dá. O CT-e OS não tem status próprio. */
export const SEFAZMS_MODELS: Readonly<Record<string, DocumentType>> = {
  'NF-e (MS)': DocumentType.NFe,
  'NFC-e (MS)': DocumentType.NFCe,
  'CT-e (MS)': DocumentType.CTe,
  'BP-e (MS)': DocumentType.BPe,
  'NF3-e (MS)': DocumentType.NF3e,
  'NFCom (MS)': DocumentType.NFCom,
};

/**
 * Cor da página para o estado do monitor, pela legenda dela: verde é resposta
 * positiva; amarelo, a primeira resposta negativa; vermelho, respostas negativas
 * seguidas. Cor desconhecida vira `null`, para o serviço ficar sem leitura em vez
 * de aparecer operacional por um estado que não entendemos.
 */
export function mapSefazMsState(status: unknown): ServiceState | null {
  switch (status) {
    case 'Verde':
      return ServiceState.Operational;
    case 'Amarelo':
      return ServiceState.SlowDown;
    case 'Vermelho':
      return ServiceState.Down;
    default:
      return null;
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Junta os pedaços do payload do React Server Components que a página manda no HTML. */
function rscPayload(html: string): string {
  const chunks = html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g);
  return [...chunks].map((m) => JSON.parse(m[1]!) as string).join('');
}

/** O texto do objeto JSON que começa em `start`, contando chaves fora das strings. */
function jsonObjectAt(text: string, start: number): string | null {
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
    } else if (c === '{') {
      depth++;
    } else if (c === '}' && --depth === 0) {
      return text.slice(start, i + 1);
    }
  }
  return null;
}

/** Os quadros (`endpoint`) da página: produção e homologação. */
function endpoints(payload: string): Record<string, unknown>[] {
  const found: Record<string, unknown>[] = [];
  const start = '{"endpoint":';
  // Continua depois do quadro lido: um quadro não traz outro dentro.
  for (let at = payload.indexOf(start); at !== -1; at = payload.indexOf(start, at)) {
    const text = jsonObjectAt(payload, at);
    if (!text) break;
    at += text.length;
    const parsed: unknown = JSON.parse(text);
    if (isObject(parsed) && isObject(parsed.endpoint)) found.push(parsed.endpoint);
  }
  return found;
}

function toStatus(model: unknown): SefazMsServiceStatus[] {
  if (!isObject(model) || typeof model.nome !== 'string' || !Array.isArray(model.webservices)) {
    return [];
  }
  const document = SEFAZMS_MODELS[model.nome];
  if (!document) return [];
  const service = model.webservices.find((w) => isObject(w) && w.nome === 'StatusServico');
  if (!isObject(service) || typeof service.horarioConsulta !== 'string') return [];
  return [
    { document, state: mapSefazMsState(service.ultimoStatus), checkedAt: service.horarioConsulta },
  ];
}

/**
 * Lê a página de disponibilidade da SEFAZ-MS. O HTML pré-renderizado mostra só
 * a animação de carregamento: o estado vem nas propriedades do payload do React
 * Server Components (`self.__next_f.push`), no quadro "Produção". Lança quando
 * esse quadro some ou não traz nenhum modelo conhecido, para a mudança de formato
 * aparecer como falha da fonte em vez de virar serviço sem leitura em silêncio.
 */
export class SefazMsParser {
  public parse(html: string): SefazMsServiceStatus[] {
    const production = endpoints(rscPayload(html)).find((e) => e.nome === 'Produção');
    if (!production || !Array.isArray(production.modelosDaNota)) {
      throw new Error('página da SEFAZ-MS sem o quadro de produção');
    }
    const statuses = production.modelosDaNota.flatMap(toStatus);
    if (statuses.length === 0) {
      throw new Error('página da SEFAZ-MS sem nenhum modelo conhecido no quadro de produção');
    }
    return statuses;
  }
}
