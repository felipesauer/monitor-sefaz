// @vitest-environment node
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, withContentSecurityPolicy } from '../scripts/csp.js';

const page = (body: string) =>
  `<!doctype html><html><head><meta charset="UTF-8" /><title>x</title></head><body>${body}</body></html>`;
const directive = (policy: string, name: string) =>
  policy.split('; ').find((d) => d.startsWith(`${name} `));

describe('contentSecurityPolicy', () => {
  it('libera cada script da página pelo hash do conteúdo, sem unsafe-inline', () => {
    const hash = createHash('sha256').update('\n alert(1)\n').digest('base64');
    const policy = contentSecurityPolicy(page('<script>\n alert(1)\n</script>'));
    expect(directive(policy, 'script-src')).toBe(`script-src 'self' 'sha256-${hash}'`);
  });

  it('não conta o arquivo nem o script de dados', () => {
    const policy = contentSecurityPolicy(
      page(
        '<script type="module" src="/a.js"></script><script type="application/ld+json">{}</script>'
      )
    );
    expect(directive(policy, 'script-src')).toBe("script-src 'self'");
  });

  it('libera a origem da API ao vivo, e nada além do site quando ela é o próprio site', () => {
    const worker = contentSecurityPolicy(page(''), 'https://api.exemplo.dev/base/');
    expect(directive(worker, 'connect-src')).toBe(
      "connect-src 'self' https://api.exemplo.dev https://api.github.com"
    );
    expect(directive(worker, 'img-src')).toBe("img-src 'self' data: https://api.exemplo.dev");
    for (const base of ['/', '', undefined]) {
      expect(directive(contentSecurityPolicy(page(''), base), 'img-src')).toBe(
        "img-src 'self' data:"
      );
    }
  });
});

describe('withContentSecurityPolicy', () => {
  it('põe a política antes de qualquer script', () => {
    const html = withContentSecurityPolicy(page('<script>1</script>'));
    expect(html.indexOf('http-equiv="Content-Security-Policy"')).toBeGreaterThan(0);
    expect(html.indexOf('http-equiv')).toBeLessThan(html.indexOf('<title>'));
  });

  it('recusa a página sem charset, que sairia sem a política', () => {
    expect(() => withContentSecurityPolicy('<html></html>')).toThrow(/CSP/);
  });
});
