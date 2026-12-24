import { describe, expect, it } from 'vitest';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, run } from '../src/index.js';
import { NOW, fakeFetch, makeIO } from './helpers.js';

const api = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  role: 'x',
  environment: 'producao',
  status: 'online',
  ...over,
});
const SEFIN = api('sefin', 'Sefin Nacional');
const ADN = api('adn', 'ADN (Ambiente de Dados Nacional)');
const RESTRITA = api('sefin-restrita', 'Sefin Nacional', { environment: 'producao-restrita' });

const file = (services: unknown[], measuredAt = '2026-12-15T16:00:00.000Z') => ({
  measuredAt,
  services,
});
const nfse = (...args: Parameters<typeof file>) => makeIO(fakeFetch(file(...args)));

describe('run status --doc nfse', () => {
  it('lê o nfse.json e sai com 0 quando a produção está no ar', async () => {
    const urls: string[] = [];
    const body = fakeFetch(file([SEFIN, ADN]));
    const { io, out } = makeIO(((input: URL, init) => {
      urls.push(String(input));
      return body(input, init);
    }) as typeof fetch);
    const args = ['status', '--doc', 'NFS-e', '--url', 'https://monitor.example/sefaz'];
    expect(await run(args, io)).toBe(EXIT_OK);
    expect(urls).toEqual(['https://monitor.example/sefaz/data/nfse.json']);
    expect(out.join('\n').split('\n')).toEqual([
      'NFS-e Nacional · atualizado em 15/12/2026 às 13:00 (Brasília)',
      '  ● Sefin Nacional                    No ar',
      '  ● ADN (Ambiente de Dados Nacional)  No ar',
    ]);
  });

  it.each([
    ['offline', 'Fora do ar  HTTP 503'],
    ['slow', 'Lenta  HTTP 503'],
  ])('sai com 2 quando uma API está %s', async (status, label) => {
    const { io, out } = nfse([SEFIN, { ...ADN, status, detail: 'HTTP 503' }]);
    expect(await run(['status', '--doc', 'nfse'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain(`● ADN (Ambiente de Dados Nacional)  ${label}`);
  });

  it('a API não lida, ou que não veio, aparece como sem leitura, e não como fora', async () => {
    for (const services of [[SEFIN, { ...ADN, status: 'offline', unread: true }], [SEFIN]]) {
      const { io, out } = nfse(services);
      expect(await run(['status', '--doc', 'nfse'], io)).toBe(EXIT_PROBLEM);
      expect(out.join('\n')).toContain('Sem leitura: ADN (Ambiente de Dados Nacional).');
      expect(out.join('\n')).not.toContain('Fora do ar');
    }
  });

  it('o ambiente de testes não muda o quadro nem o código', async () => {
    const { io, out } = nfse([SEFIN, ADN, { ...RESTRITA, status: 'offline' }]);
    expect(await run(['status', '--doc', 'nfse'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).not.toContain('Fora do ar');
  });

  it('leitura velha avisa e sai com 2', async () => {
    const { io, out } = nfse([SEFIN, ADN], new Date(NOW - 35 * 60_000).toISOString());
    expect(await run(['status', '--doc', 'nfse'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain('Atenção: esta leitura é de 35 min atrás');
  });

  it('--json traz as APIs, inclusive a de testes, e o que ficou sem leitura', async () => {
    const { io, out } = nfse([SEFIN, { ...ADN, unread: true }, RESTRITA, { id: 'x' }]);
    expect(await run(['status', '--doc', 'nfse', '--json'], io)).toBe(EXIT_PROBLEM);
    const body = JSON.parse(out.join('\n')) as { services: { id: string }[]; unread: string[] };
    expect(body.services.map((s) => s.id)).toEqual(['sefin', 'adn', 'sefin-restrita']);
    expect(body.unread).toEqual(['ADN (Ambiente de Dados Nacional)']);
  });

  it('recusa a UF e o watch, dizendo o comando certo', async () => {
    for (const args of [['status', 'MT'], ['watch']]) {
      const { io, err } = nfse([SEFIN, ADN]);
      expect(await run([...args, '--doc', 'nfse'], io)).toBe(EXIT_ERROR);
      expect(err.join('\n')).toContain('status --doc nfse');
    }
  });

  it('sai com 1 quando o arquivo não veio', async () => {
    const missing = makeIO(fakeFetch({}, 404));
    expect(await run(['status', '--doc', 'nfse'], missing.io)).toBe(EXIT_ERROR);
    expect(missing.err.join('\n')).toContain('HTTP 404');
    const other = makeIO(fakeFetch({}));
    expect(await run(['status', '--doc', 'nfse'], other.io)).toBe(EXIT_ERROR);
    expect(other.err.join('\n')).toContain('nfse.json');
  });
});
