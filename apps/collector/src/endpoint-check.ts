import { writeFileSync } from 'node:fs';
import https from 'node:https';
import type { TLSSocket } from 'node:tls';
import { URL } from 'node:url';
import { Catalog, DocumentType, Environment, type CatalogEntry } from '@monitor-sefaz/catalog';
import { sefazCertificates } from '@monitor-sefaz/core';
import {
  certificateSummary,
  checkPeerCertificate,
  confirmSuspects,
  verdictForErrorCode,
  verdictForStatus,
  type Probe,
} from './endpointCheck.js';
import { envNumber } from './envNumber.js';

/**
 * Sanidade dos endpoints SOAP do catálogo.
 *
 * O `@monitor-sefaz/catalog` é publicado no npm, e a lista de endpoints é o
 * dado dele com maior chance de envelhecer em silêncio: a SEFAZ move um
 * webservice de caminho e nada avisa: já aconteceu com o SP, que passou a
 * responder 404 num endpoint que continuava no catálogo. Como o monitor opera
 * por padrão no modo sem certificado, nenhuma rotina normal exercita esses
 * endereços, e o erro só apareceria para quem usasse o pacote no modo SOAP.
 *
 * Este check é DELIBERADAMENTE raso: só pergunta se existe algo servindo
 * naquele endereço. Não valida o serviço em si (isso exigiria certificado A1),
 * então:
 *
 * - 200, 401, 403, 405, 500 → endereço VÁLIDO. O host respondeu; recusar o
 *   nosso GET sem certificado ou sem envelope SOAP é o comportamento esperado.
 * - 404, 410 → SUSPEITO. O caminho provavelmente mudou.
 * - DNS não resolve → SUSPEITO. O host saiu do ar de vez.
 *   Todo suspeito é visto mais duas vezes, com um minuto entre elas, antes de valer.
 * - Timeout / conexão recusada → INCONCLUSIVO. Instabilidade momentânea não é
 *   drift; reportamos à parte para não gerar alarme falso.
 *
 * Só os SUSPEITOS falham o processo.
 *
 * Com `ENDPOINT_CHECK_REPORT`, grava o resultado de cada endpoint em JSON nesse
 * arquivo; o `endpoint-issue.ts` lê esse relatório para cuidar da issue.
 *
 * Usamos `node:https` com `rejectUnauthorized: false`, e não o `fetch` nativo:
 * um certificado que não confere não diz nada sobre o caminho, que é o que o
 * check verifica, e nada é enviado aqui. Se ele confere com a lista que o modo
 * SOAP usa (`sefazCertificates`) sai à parte, no log.
 */

const TIMEOUT_MS = envNumber('ENDPOINT_CHECK_TIMEOUT_MS', 15_000);
const CONCURRENCY = envNumber('ENDPOINT_CHECK_CONCURRENCY', 6);
const RETRY_WAIT_MS = envNumber('ENDPOINT_CHECK_RETRY_WAIT_MS', 60_000);

/** Um endereço serve para os dois ambientes; testamos cada URL uma vez só. */
function uniqueEndpoints(catalog: Catalog): Map<string, CatalogEntry[]> {
  const byUrl = new Map<string, CatalogEntry[]>();
  for (const environment of [Environment.Production, Environment.Homologation]) {
    for (const document of Object.values(DocumentType)) {
      for (const entry of catalog.list(document, environment)) {
        byUrl.set(entry.url, [...(byUrl.get(entry.url) ?? []), entry]);
      }
    }
  }
  return byUrl;
}

/** As mesmas CAs do modo SOAP. */
const CA = sefazCertificates();

/** O que se sabe do servidor antes da resposta, ou mesmo sem ela. */
interface Handshake {
  certificate?: true | string;
  resolved?: boolean;
}

/** Faz um GET cru e devolve só o status; `seen` guarda o que se soube no caminho. */
function requestStatus(url: string, seen: Handshake): Promise<number> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const req = https.request(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || 443,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        ca: CA,
        rejectUnauthorized: false,
        timeout: TIMEOUT_MS,
        headers: {
          'User-Agent':
            'monitor-sefaz/endpoint-check (+https://github.com/felipesauer/monitor-sefaz)',
        },
      },
      (res) => {
        // Só interessa a linha de status; drenamos para liberar o socket.
        res.resume();
        resolve(res.statusCode ?? 0);
      }
    );
    req.on('socket', (socket) => {
      const tls = socket as TLSSocket;
      tls.once('lookup', (err: Error | null) => (seen.resolved = !err));
      // No TLS 1.2, quem exige certificado de cliente corta antes do `secureConnect`, mas a
      // essa altura o certificado do servidor já chegou.
      tls.once('keylog', () => {
        const result = checkPeerCertificate(tls.getPeerCertificate(true), target.hostname, CA);
        if (result !== undefined) seen.certificate = result;
      });
      tls.once('secureConnect', () => {
        // Os tipos dizem `Error`, mas o Node põe aqui o código do erro, em texto.
        seen.certificate = tls.authorized || String(tls.authorizationError);
      });
    });
    req.on('timeout', () => req.destroy(new Error(`timeout após ${TIMEOUT_MS}ms`)));
    req.on('error', reject);
    req.end();
  });
}

/** Quem usa o endereço, para o relatório apontar o que corrigir. */
const usersOf = (entries: CatalogEntry[]): string =>
  [...new Set(entries.map((e) => `${e.document}/${e.authorizer}`))].join(', ');

async function probe(url: string, users: string): Promise<Probe> {
  const seen: Handshake = {};
  try {
    const status = await requestStatus(url, seen);
    return { url, verdict: verdictForStatus(status), detail: `HTTP ${status}`, users, ...seen };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    const detail = err instanceof Error ? err.message : String(err);
    return {
      url,
      verdict: verdictForErrorCode(code),
      detail: code ? `${code}: ${detail}` : detail,
      users,
      ...seen,
    };
  }
}

/** Executa em lotes para não abrir 60 conexões simultâneas com a SEFAZ. */
async function probeAll(byUrl: Map<string, CatalogEntry[]>): Promise<Probe[]> {
  const items = [...byUrl.entries()];
  const results: Probe[] = [];
  for (let i = 0; i < items.length; i += CONCURRENCY) {
    const batch = items.slice(i, i + CONCURRENCY);
    results.push(
      ...(await Promise.all(batch.map(([url, entries]) => probe(url, usersOf(entries)))))
    );
  }
  return results;
}

async function main(): Promise<void> {
  const byUrl = uniqueEndpoints(new Catalog());
  console.log(`Verificando ${byUrl.size} endpoints únicos do catálogo…\n`);

  const results = await confirmSuspects(
    await probeAll(byUrl),
    ({ url, users }) => probe(url, users),
    () => new Promise((resolve) => setTimeout(resolve, RETRY_WAIT_MS))
  );
  const reportFile = process.env.ENDPOINT_CHECK_REPORT;
  if (reportFile) writeFileSync(reportFile, JSON.stringify(results, null, 2));

  const suspect = results.filter((r) => r.verdict === 'suspect');
  const inconclusive = results.filter((r) => r.verdict === 'inconclusive');
  const ok = results.length - suspect.length - inconclusive.length;

  for (const r of results.filter((x) => x.verdict !== 'ok')) {
    const mark = r.verdict === 'suspect' ? '❌' : '⚠️ ';
    console.log(`${mark} [${r.users}] ${r.url}\n     ${r.detail}`);
  }

  console.log(
    `\n${ok} respondendo · ${suspect.length} suspeitos · ${inconclusive.length} inconclusivos`
  );

  console.log(`\n${certificateSummary(results).join('\n')}`);

  if (suspect.length > 0) {
    console.error(
      `\n❌ ${suspect.length} endpoint(s) com caminho ou host inválido (404/410/DNS).` +
        ` Confirme no portal do autorizador e atualize packages/catalog/src/endpoints.ts.`
    );
    process.exit(1);
  }
  if (inconclusive.length > 0) {
    // Rede instável não é drift: não falha o processo.
    console.log('\n⚠️  Alguns endpoints não responderam (rede/TLS). Sem conclusão sobre eles.');
  }
  console.log('\n✅ Nenhum endpoint com caminho inválido.');
}

void main();
