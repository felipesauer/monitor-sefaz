import { X509Certificate } from 'node:crypto';
import type { DetailedPeerCertificate } from 'node:tls';
import { describe, expect, it } from 'vitest';
import { sefazCertificates } from '@monitor-sefaz/core';
import {
  certificateSummary,
  checkPeerCertificate,
  confirmSuspects,
  planIssue,
  verdictForErrorCode,
  verdictForStatus,
  type Probe,
  type Verdict,
} from '../src/endpointCheck.js';

const RUN_URL = 'https://github.com/o/r/actions/runs/1';
const DETAIL: Record<Verdict, string> = {
  ok: 'HTTP 200',
  suspect: 'HTTP 404',
  inconclusive: 'ETIMEDOUT: timeout',
};
const probe = (name: string, verdict: Verdict, detail = DETAIL[verdict]): Probe => ({
  url: `https://${name}.example/ws/Status4`,
  verdict,
  detail,
  users: `NFe/${name.toUpperCase()}`,
});
/** Corpo da issue que uma rodada anterior deixou aberta. */
const bodyFor = (...names: string[]): string =>
  planIssue(
    names.map((n) => probe(n, 'suspect')),
    null,
    RUN_URL
  ).body;

describe('checkPeerCertificate', () => {
  const CA = sefazCertificates();
  const find = (name: string) =>
    CA.map((pem) => new X509Certificate(pem)).find((c) => c.subject.includes(`CN=${name}`))!;
  const root = { raw: find('Autoridade Certificadora Raiz Brasileira v10').raw } as Issued;
  root.issuerCertificate = root;
  type Issued = DetailedPeerCertificate;
  /** Uma intermediária da ICP-Brasil no lugar do certificado de um servidor. */
  const leaf = (issuerCertificate?: Issued): Issued =>
    ({
      raw: find('AC SOLUTI SSL EV G4').raw,
      subject: {},
      subjectaltname: 'DNS:nfe.example',
      issuerCertificate,
    }) as Issued;
  const check = (cert: Issued, host = 'nfe.example', trusted = CA, now = '2026-12-25') =>
    checkPeerCertificate(cert, host, trusted, new Date(now));

  it('confere uma cadeia que chega a uma raiz da lista', () => {
    expect(check(leaf(root))).toBe(true);
  });

  it('diz por que não confere, com os códigos do Node', () => {
    expect(check(leaf())).toBe('UNABLE_TO_GET_ISSUER_CERT_LOCALLY');
    expect(check(leaf(root), 'outro.example')).toBe('ERR_TLS_CERT_ALTNAME_INVALID');
    expect(check(leaf(root), 'nfe.example', [])).toBe('SELF_SIGNED_CERT_IN_CHAIN');
    expect(check(leaf(root), 'nfe.example', CA, '2040-01-01')).toBe('CERT_HAS_EXPIRED');
    expect(check(leaf(root), 'nfe.example', CA, '2010-01-01')).toBe('CERT_NOT_YET_VALID');
    const other = { raw: find('AC Certisign ICP-Brasil SSL EV G4').raw } as Issued;
    expect(check(leaf(other))).toBe('CERT_SIGNATURE_FAILURE');
  });

  it('sem certificado lido, não conclui nada', () => {
    expect(check({} as Issued)).toBeUndefined();
  });
});

describe('certificateSummary', () => {
  it('conta por servidor, lista os que não conferem e diz quantos ficaram sem leitura', () => {
    const at = (url: string, certificate?: true | string): Probe => ({
      ...probe('x', 'ok'),
      url,
      certificate,
    });
    expect(
      certificateSummary([
        at('https://b.example/ws/1', 'CERT_HAS_EXPIRED'),
        at('https://a.example/ws/1'),
        at('https://a.example/ws/2', true),
        at('https://c.example/ws/1'),
      ])
    ).toEqual([
      'Certificado do servidor: 1 de 2 conferem (1 sem leitura)',
      '  b.example: CERT_HAS_EXPIRED',
    ]);
  });
});

describe('verdictForStatus', () => {
  it('só 404 e 410 são suspeitos', () => {
    expect([404, 410].map(verdictForStatus)).toEqual(['suspect', 'suspect']);
    expect([200, 401, 403, 405, 500, 503].every((s) => verdictForStatus(s) === 'ok')).toBe(true);
  });
});

describe('verdictForErrorCode', () => {
  it('host fora do DNS é suspeito', () => {
    expect(verdictForErrorCode('ENOTFOUND')).toBe('suspect');
  });

  it('rede, TLS e DNS temporariamente fora são inconclusivos', () => {
    for (const code of ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'EPROTO']) {
      expect(verdictForErrorCode(code)).toBe('inconclusive');
    }
    expect(verdictForErrorCode(undefined)).toBe('inconclusive');
  });
});

describe('confirmSuspects', () => {
  it('o suspeito que responde ao ser visto de novo deixa de ser suspeito', async () => {
    const asked: string[] = [];
    let waits = 0;
    const results = await confirmSuspects(
      [probe('ba', 'suspect'), probe('sp', 'suspect'), probe('mt', 'ok')],
      async (p) => {
        asked.push(p.users);
        return p.users === 'NFe/BA' ? probe('ba', 'ok') : p;
      },
      async () => void waits++
    );
    expect(results.map((p) => p.verdict)).toEqual(['ok', 'suspect', 'ok']);
    expect(asked).toEqual(['NFe/BA', 'NFe/SP', 'NFe/SP']);
    expect(waits).toBe(2);
  });

  it('sem suspeito, não espera nem pergunta de novo', async () => {
    const never = () => Promise.reject(new Error('não devia chamar'));
    const probes = [probe('sp', 'ok'), probe('ms', 'inconclusive')];
    expect(await confirmSuspects(probes, never, never)).toEqual(probes);
  });
});

describe('planIssue', () => {
  it('abre a issue com a lista dos suspeitos', () => {
    const plan = planIssue([probe('sp', 'suspect'), probe('mt', 'ok')], null, RUN_URL);
    expect(plan.action).toBe('open');
    expect(plan.title).toBe('1 endpoint suspeito no catálogo');
    expect(plan.body).toContain('**NFe/SP**: `https://sp.example/ws/Status4`');
    expect(plan.body).toContain('`HTTP 404`');
    expect(plan.body).toContain(RUN_URL);
    expect(plan.body).not.toContain('mt.example');
  });

  it('não abre issue por falha de rede ou TLS', () => {
    expect(planIssue([probe('sp', 'inconclusive')], null, RUN_URL).action).toBe('none');
  });

  it('comenta na issue aberta e atualiza a lista', () => {
    const plan = planIssue(
      [probe('sp', 'suspect'), probe('mt', 'suspect')],
      bodyFor('sp'),
      RUN_URL
    );
    expect(plan.action).toBe('comment');
    expect(plan.title).toBe('2 endpoints suspeitos no catálogo');
    expect(plan.body).toContain('mt.example');
    expect(plan.comment).toContain('Ainda há 2 endpoints com caminho ou host inválido');
    expect(plan.comment).toContain('mt.example');
  });

  it('fecha quando todos os da lista voltam a responder', () => {
    const plan = planIssue([probe('sp', 'ok'), probe('mt', 'ok')], bodyFor('sp', 'mt'), RUN_URL);
    expect(plan.action).toBe('close');
    expect(plan.comment).toContain('voltaram a responder');
  });

  it('fecha quando a URL corrigida saiu do catálogo', () => {
    expect(planIssue([probe('sp-novo', 'ok')], bodyFor('sp'), RUN_URL).action).toBe('close');
  });

  it('não fecha quando um suspeito agora ficou sem conclusão', () => {
    const plan = planIssue(
      [probe('sp', 'inconclusive'), probe('mt', 'ok')],
      bodyFor('sp', 'mt'),
      RUN_URL
    );
    expect(plan.action).toBe('update');
    expect(plan.title).toBe('1 endpoint suspeito no catálogo');
    expect(plan.body).toContain('sp.example');
    expect(plan.body).not.toContain('mt.example');
  });

  it('segue lembrando do suspeito depois de várias rodadas sem conclusão', () => {
    const probes = [probe('sp', 'inconclusive')];
    const first = planIssue(probes, bodyFor('sp'), RUN_URL);
    expect(planIssue(probes, first.body, RUN_URL).action).toBe('update');
    expect(planIssue([probe('sp', 'ok')], first.body, RUN_URL).action).toBe('close');
  });

  it('quem sumiu do DNS sai da lista quando o host volta, mesmo recusando a conexão', () => {
    const reset = probe('ms', 'inconclusive', 'ECONNRESET: read ECONNRESET');
    const gone = probe('ms', 'suspect', 'ENOTFOUND: getaddrinfo ENOTFOUND ms.example');
    const { body } = planIssue([gone], null, RUN_URL);
    expect(planIssue([{ ...reset, resolved: true }], body, RUN_URL).action).toBe('close');
    expect(planIssue([{ ...reset, resolved: false }], body, RUN_URL).action).toBe('update');
    // O host existir não diz nada do caminho que deu 404.
    expect(planIssue([{ ...reset, resolved: true }], bodyFor('ms'), RUN_URL).action).toBe('update');
  });

  it('o motivo da suspeita segue na issue depois de uma rodada sem conclusão', () => {
    const gone = probe('ms', 'suspect', 'ENOTFOUND: getaddrinfo ENOTFOUND ms.example');
    const { body } = planIssue([gone], null, RUN_URL);
    const next = planIssue([probe('ms', 'inconclusive')], body.replace(/\n/g, '\r\n'), RUN_URL);
    expect(next.body).toContain('Resposta: `ENOTFOUND: getaddrinfo ENOTFOUND ms.example`');
    const back = { ...probe('ms', 'inconclusive'), resolved: true };
    expect(planIssue([back], next.body, RUN_URL).action).toBe('close');
  });

  it('inconclusivo que nunca foi suspeito não entra na lista nem segura a issue', () => {
    const plan = planIssue(
      [probe('sp', 'suspect'), probe('ba', 'inconclusive')],
      bodyFor('sp'),
      RUN_URL
    );
    expect(plan.body).not.toContain('ba.example');
    const next = planIssue([probe('sp', 'ok'), probe('ba', 'inconclusive')], plan.body, RUN_URL);
    expect(next.action).toBe('close');
  });

  it('não confunde uma URL com outra que começa igual', () => {
    const base = probe('sp', 'inconclusive');
    const longer = { ...probe('sp', 'suspect'), url: `${base.url}?wsdl` };
    const { body } = planIssue([longer], null, RUN_URL);
    expect(planIssue([base, { ...longer, verdict: 'ok' }], body, RUN_URL).action).toBe('close');
  });

  it('texto vindo da rede não quebra a formatação', () => {
    const plan = planIssue([probe('sp', 'suspect', 'erro `x`\n\n# oi @alguem')], null, RUN_URL);
    expect(plan.body).toContain('Resposta: `erro x # oi @alguem`');
  });
});
