import { describe, it, expect } from 'vitest';
import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import type { Agent } from 'node:https';
import { ICP_BRASIL_SSL_CERTIFICATES } from '../../src/http/icpBrasil.js';
import {
  ISRG_ROOT_YR,
  sefazCertificates,
  trustedRootCertificates,
} from '../../src/http/trustedRoots.js';
import { createPortalClient } from '../../src/http/portalClient.js';

describe('trustedRootCertificates', () => {
  it('traz a ISRG Root YR oficial, autoassinada e válida até 2045', () => {
    const cert = new X509Certificate(ISRG_ROOT_YR);
    expect(cert.subject).toContain('CN=Root YR');
    expect(cert.issuer).toBe(cert.subject);
    expect(cert.fingerprint256).toBe(
      'E5:7B:7E:6F:15:0C:41:91:02:E8:D5:C0:55:72:9F:F9:67:B9:D1:A8:29:BF:00:CE:C8:9C:A6:04:EB:F4:A8:6F'
    );
    expect(new Date(cert.validTo).getUTCFullYear()).toBe(2045);
  });

  it('soma a raiz às CAs do Node, sem trocar nenhuma', () => {
    const roots = trustedRootCertificates();
    expect(roots).toEqual(expect.arrayContaining([...rootCertificates]));
    expect(roots.filter((pem) => pem.trim() === ISRG_ROOT_YR.trim())).toHaveLength(1);
  });
});

describe('sefazCertificates', () => {
  const [root, ...intermediates] = ICP_BRASIL_SSL_CERTIFICATES.map((p) => new X509Certificate(p));

  it('traz a raiz SSL v10 oficial da ICP-Brasil', () => {
    expect(root!.subject).toContain('CN=Autoridade Certificadora Raiz Brasileira v10');
    expect(root!.verify(root!.publicKey)).toBe(true);
    expect(root!.fingerprint256).toBe(
      '6E:0B:FF:06:9A:26:99:4C:15:DE:2C:48:88:CC:54:AF:84:88:2E:54:95:B7:FB:F6:6B:E9:CC:FF:EC:74:89:F6'
    );
  });

  it('as intermediárias são autoridades assinadas por essa raiz', () => {
    expect(intermediates).toHaveLength(3);
    for (const cert of intermediates) {
      expect(cert.ca).toBe(true);
      expect(cert.verify(root!.publicKey)).toBe(true);
    }
  });

  it('soma a cadeia às dos portais, sem trocar nenhuma', () => {
    expect(sefazCertificates()).toEqual([
      ...trustedRootCertificates(),
      ...ICP_BRASIL_SSL_CERTIFICATES,
    ]);
  });
});

describe('createPortalClient', () => {
  it('usa as raízes somadas no agente HTTPS', () => {
    const client = createPortalClient(1000);
    const agent = client.defaults.httpsAgent as Agent & { options: { ca?: string[] } };
    expect(agent.options.ca).toContain(ISRG_ROOT_YR);
    expect(agent.options.ca).toEqual(trustedRootCertificates());
  });
});
