/**
 * Parte pura do `endpoint-check`: classifica cada resposta e decide o que fazer
 * com a issue de endpoint suspeito. Sem rede e sem GitHub, para dar para testar.
 */
import { X509Certificate } from 'node:crypto';
import { checkServerIdentity, type DetailedPeerCertificate } from 'node:tls';

export type Verdict = 'ok' | 'suspect' | 'inconclusive';

export interface Probe {
  readonly url: string;
  readonly verdict: Verdict;
  readonly detail: string;
  /** Quem usa o endereço (`NFe/SP, NFCe/SP`), para apontar o que corrigir. */
  readonly users: string;
  /**
   * O certificado do servidor confere com a lista do modo SOAP? `true`, ou o código do erro.
   * Sem valor quando a conexão não chegou a abrir.
   */
  readonly certificate?: true | string;
  /** O DNS achou o host, mesmo que a conexão tenha falhado depois. */
  readonly resolved?: boolean;
}

/**
 * Confere a cadeia que o servidor mandou, como o Node confere: nome, validade, assinaturas e
 * uma raiz da lista no fim. Serve para quem exige certificado de cliente e corta a conexão
 * antes de o Node dar o resultado dele. Sem certificado lido, `undefined`.
 */
export function checkPeerCertificate(
  leaf: DetailedPeerCertificate,
  host: string,
  trusted: readonly string[],
  now = new Date()
): true | string | undefined {
  // Sem certificado ainda, o Node devolve um objeto vazio.
  if (!(leaf as Partial<DetailedPeerCertificate>).raw) return undefined;
  if (checkServerIdentity(host, leaf)) return 'ERR_TLS_CERT_ALTNAME_INVALID';
  for (let cert = leaf; ; cert = cert.issuerCertificate) {
    const x509 = new X509Certificate(cert.raw);
    if (now < new Date(x509.validFrom)) return 'CERT_NOT_YET_VALID';
    if (now > new Date(x509.validTo)) return 'CERT_HAS_EXPIRED';
    const issuer = cert.issuerCertificate as DetailedPeerCertificate | undefined;
    if (!issuer) return 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY';
    if (issuer === cert) {
      const known = trusted.some((pem) => new X509Certificate(pem).raw.equals(x509.raw));
      return known || 'SELF_SIGNED_CERT_IN_CHAIN';
    }
    if (!x509.verify(new X509Certificate(issuer.raw).publicKey)) return 'CERT_SIGNATURE_FAILURE';
  }
}

/**
 * O resumo dos certificados, por servidor. Não muda o veredito: um que não confere continua no
 * mesmo endereço, e o sinal aqui é de que falta uma emissora em `packages/core/src/http/icpBrasil.ts`.
 */
export function certificateSummary(probes: readonly Probe[]): string[] {
  const byHost = new Map<string, true | string | undefined>();
  for (const { url, certificate } of probes) {
    const { host } = new URL(url);
    byHost.set(host, byHost.get(host) ?? certificate);
  }
  const read = [...byHost].filter(([, c]) => c !== undefined);
  const untrusted = read.filter(([, c]) => c !== true).sort(([a], [b]) => a.localeCompare(b));
  return [
    `Certificado do servidor: ${read.length - untrusted.length} de ${read.length} conferem` +
      (read.length < byHost.size ? ` (${byHost.size - read.length} sem leitura)` : ''),
    ...untrusted.map(([host, code]) => `  ${host}: ${code}`),
  ];
}

/** Resposta do host, seja qual for o status, prova que o endereço existe. */
export function verdictForStatus(status: number): Verdict {
  return status === 404 || status === 410 ? 'suspect' : 'ok';
}

/** Um host que não resolve mais em DNS sumiu; o resto é instabilidade. */
export function verdictForErrorCode(code: string | undefined): Verdict {
  return code === 'ENOTFOUND' ? 'suspect' : 'inconclusive';
}

/** Quantas vezes um suspeito é visto de novo na mesma rodada antes de virar issue. */
const SUSPECT_RETRIES = 2;

/**
 * Pergunta de novo a cada suspeito, com uma espera antes. O DNS de quem consulta falha às vezes
 * por alguns minutos: só segue suspeito quem respondeu assim em todas.
 */
export async function confirmSuspects(
  probes: readonly Probe[],
  probeAgain: (probe: Probe) => Promise<Probe>,
  wait: () => Promise<void>
): Promise<Probe[]> {
  let results = [...probes];
  for (let i = 0; i < SUSPECT_RETRIES; i++) {
    if (!results.some((p) => p.verdict === 'suspect')) break;
    await wait();
    results = await Promise.all(results.map((p) => (p.verdict === 'suspect' ? probeAgain(p) : p)));
  }
  return results;
}

/**
 * O que fazer com a issue:
 *
 * - `open`: há suspeito e nenhuma issue aberta.
 * - `comment`: há suspeito e a issue já existe; atualiza a lista e comenta.
 * - `update`: nenhum suspeito agora, mas algum endpoint da lista ficou sem
 *   conclusão. Atualiza a lista, sem comentar e sem fechar. Quem entrou por ter sumido do DNS
 *   sai assim que o host volta a existir, mesmo que recuse a conexão sem certificado.
 * - `close`: nenhum endpoint da lista segue suspeito ou sem conclusão.
 * - `none`: nada a fazer.
 */
export type IssueAction = 'open' | 'comment' | 'update' | 'close' | 'none';

export interface IssuePlan {
  readonly action: IssueAction;
  readonly title: string;
  readonly body: string;
  readonly comment: string;
}

/** Texto vindo da rede vira código em uma linha só: sem quebra e sem crase. */
function inlineCode(text: string): string {
  return `\`${text.replace(/[\s`]+/g, ' ').trim()}\``;
}

function listItem(probe: Probe): string {
  return `- **${probe.users}**: ${inlineCode(probe.url)}\n  Resposta: ${inlineCode(probe.detail)}`;
}

/** A resposta que pôs o endereço na lista, lida do corpo da issue; `null` se ele não está lá. */
function listedDetail(body: string, url: string): string | null {
  const item = `${inlineCode(url)}\n  Resposta: \``;
  const start = body.indexOf(item);
  if (start < 0) return null;
  const from = start + item.length;
  return body.slice(from, body.indexOf('`', from));
}

function count(n: number): string {
  return n === 1 ? '1 endpoint' : `${n} endpoints`;
}

function issueTitle(n: number): string {
  return `${count(n)} ${n === 1 ? 'suspeito' : 'suspeitos'} no catálogo`;
}

function issueBody(suspect: readonly Probe[], pending: readonly Probe[], runUrl: string): string {
  const lines = [
    'A verificação semanal do catálogo achou endereços de webservice que parecem ter mudado.',
    '',
  ];
  if (suspect.length > 0) {
    lines.push('## Suspeitos', '');
    lines.push('Responderam 404 ou 410, ou o host não existe mais no DNS.', '');
    lines.push(...suspect.map(listItem), '');
  }
  if (pending.length > 0) {
    lines.push('## Suspeitos antes, sem conclusão agora', '');
    lines.push(
      'Não responderam na última rodada, por rede ou TLS. Seguem na lista até responder. A resposta' +
        ' abaixo é a que levantou a suspeita.',
      ''
    );
    lines.push(...pending.map(listItem), '');
  }
  lines.push(
    '## O que fazer',
    '',
    '1. Confirme o endereço no portal do autorizador.',
    '2. Corrija em `packages/catalog/src/endpoints.ts` e atualize `packages/catalog/test/`.',
    '3. Rode o workflow de novo, ou espere a próxima segunda-feira.',
    '',
    `Última rodada: ${runUrl}`,
    '',
    'O workflow reescreve o título e este texto a cada rodada e fecha a issue sozinho quando' +
      ' nenhum endpoint da lista seguir suspeito ou sem conclusão. Para anotar algo, use um' +
      ' comentário.'
  );
  return `${lines.join('\n')}\n`;
}

/**
 * Decide a ação e monta os textos.
 *
 * A própria issue guarda o estado: um endpoint era suspeito se a URL dele está
 * no corpo. Por isso o corpo só lista suspeitos, nunca os inconclusivos comuns,
 * e um suspeito que agora deu timeout não faz a issue fechar. O item guarda também a resposta
 * que levantou a suspeita, que diz o que basta para ele sair da lista.
 *
 * @param openIssueBody corpo da issue aberta; `null` quando não há nenhuma.
 */
export function planIssue(
  probes: readonly Probe[],
  openIssueBody: string | null,
  runUrl: string
): IssuePlan {
  const suspect = probes.filter((p) => p.verdict === 'suspect');
  const listed = openIssueBody?.replace(/\r\n/g, '\n') ?? '';
  const pending = probes.flatMap((p) => {
    if (p.verdict !== 'inconclusive') return [];
    const detail = listedDetail(listed, p.url);
    if (detail === null || (p.resolved && detail.startsWith('ENOTFOUND'))) return [];
    return [{ ...p, detail }];
  });

  const plan = (action: IssueAction, comment = ''): IssuePlan => ({
    action,
    title: issueTitle(suspect.length + pending.length),
    body: issueBody(suspect, pending, runUrl),
    comment,
  });

  if (openIssueBody === null) return plan(suspect.length > 0 ? 'open' : 'none');
  if (suspect.length > 0) {
    return plan(
      'comment',
      `Ainda há ${count(suspect.length)} com caminho ou host inválido ([rodada](${runUrl})):\n\n` +
        `${suspect.map(listItem).join('\n')}\n`
    );
  }
  if (pending.length > 0) return plan('update');
  return plan(
    'close',
    `Os endpoints desta lista voltaram a responder, voltaram ao DNS ou saíram do catálogo` +
      ` ([rodada](${runUrl})).\n`
  );
}
