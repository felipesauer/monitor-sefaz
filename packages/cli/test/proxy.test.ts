import { describe, expect, it } from 'vitest';
import { proxyHint } from '../src/proxy.js';

const SITE = new URL('https://exemplo.com/data/status.json');
const PROXY = 'http://ana:segredo@proxy.empresa:3128';

describe('proxyHint', () => {
  it('sem proxy no ambiente, não diz nada', () => {
    expect(proxyHint(SITE, {}, '24.1.0')).toBe('');
    expect(proxyHint(SITE, { HTTPS_PROXY: '' }, '24.1.0')).toBe('');
  });

  it('com proxy e sem a variável do Node, diz qual ligar, sem mostrar o endereço', () => {
    for (const name of ['HTTPS_PROXY', 'https_proxy']) {
      const hint = proxyHint(SITE, { [name]: PROXY }, '22.21.0');
      expect(hint).toContain(`Há um proxy em ${name}`);
      expect(hint).toContain('NODE_USE_ENV_PROXY=1');
      expect(hint).not.toContain('segredo');
    }
  });

  it.each(['20.20.2', '22.20.0', '23.11.0'])(
    'no Node %s, que não conhece a variável, manda trocar de versão mesmo com ela ligada',
    (version) => {
      const env = { HTTPS_PROXY: PROXY, NODE_USE_ENV_PROXY: '1' };
      expect(proxyHint(SITE, env, version)).toContain(`este Node (${version}) não passa por ele`);
    }
  );

  it('com tudo ligado, a falha é do proxy ou de quem ele libera', () => {
    const env = { HTTPS_PROXY: PROXY, NODE_USE_ENV_PROXY: '1' };
    expect(proxyHint(SITE, env, '24.0.0')).toContain('A leitura passa pelo proxy de HTTPS_PROXY');
  });

  it('olha a variável do protocolo e ignora o endereço local', () => {
    const http = new URL('http://monitor.empresa/data/status.json');
    expect(proxyHint(http, { HTTPS_PROXY: PROXY }, '24.0.0')).toBe('');
    expect(proxyHint(http, { HTTP_PROXY: PROXY }, '24.0.0')).toContain('HTTP_PROXY');
    const local = new URL('http://localhost:3333/data/status.json');
    expect(proxyHint(local, { HTTP_PROXY: PROXY }, '24.0.0')).toBe('');
  });
});
