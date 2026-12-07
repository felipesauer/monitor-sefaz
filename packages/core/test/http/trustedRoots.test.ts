import { describe, it, expect } from 'vitest';
import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import type { Agent } from 'node:https';
import { ISRG_ROOT_YR, trustedRootCertificates } from '../../src/http/trustedRoots.js';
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

describe('createPortalClient', () => {
  it('usa as raízes somadas no agente HTTPS', () => {
    const client = createPortalClient(1000);
    const agent = client.defaults.httpsAgent as Agent & { options: { ca?: string[] } };
    expect(agent.options.ca).toContain(ISRG_ROOT_YR);
    expect(agent.options.ca?.length).toBe(rootCertificates.length + 1);
  });
});
