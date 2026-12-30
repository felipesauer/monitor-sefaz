import { describe, expect, it } from 'vitest';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, run } from '../src/index.js';
import { NOW, fakeFetch, makeIO, sequenceFetch, watchIO } from './helpers.js';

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

  it('recusa a UF, dizendo o comando certo', async () => {
    for (const command of ['status', 'watch']) {
      const { io, err } = nfse([SEFIN, ADN]);
      expect(await run([command, 'MT', '--doc', 'nfse'], io)).toBe(EXIT_ERROR);
      expect(err.join('\n')).toContain(`Use sem a UF: ${command} --doc nfse.`);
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

describe('run watch --doc nfse', () => {
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 15, 16, minutes)).toISOString();
  const up = (minutes: number) => file([SEFIN, ADN, RESTRITA], at(minutes));
  const down = (minutes: number) =>
    file([{ ...SEFIN, status: 'offline', detail: 'HTTP 503' }, ADN], at(minutes));
  const watchNfse = (steps: unknown[], ...args: string[]) => {
    const io = watchIO(sequenceFetch(steps).fetchImpl);
    return { ...io, done: run(['watch', '--doc', 'nfse', ...args], io.io) };
  };

  it('sai com 2 quando a Sefin cai, imprimindo só a mudança', async () => {
    const { done, out, err } = watchNfse([up(0), up(5), down(10)]);
    expect(await done).toBe(EXIT_PROBLEM);
    expect(err[0]).toContain('Vigiando NFS-e Nacional, lendo a cada 60 s.');
    expect(out).toHaveLength(2);
    expect(out[0]).toContain('NFS-e Nacional');
    expect(out[1]).toContain('Sefin Nacional: No ar → Fora do ar (HTTP 503)');
  });

  it('com --json, traz a leitura e cada API que mudou, com "unread" na que ficou sem leitura', async () => {
    const steps = [down(0), file([SEFIN], at(5)), up(10)];
    const { done, out } = watchNfse(steps, '--until-ok', '--json');
    expect(await done).toBe(EXIT_OK);
    const [reading, ...changes] = out.map((line) => JSON.parse(line));
    expect(reading).toMatchObject({ type: 'reading', generatedAt: at(0), unread: [] });
    expect(reading.services).toHaveLength(2);
    const change = (minutes: number, id: string, from: string, to: string) =>
      expect.objectContaining({ type: 'change', generatedAt: at(minutes), id, from, to });
    expect(changes).toEqual([
      change(5, 'sefin', 'offline', 'online'),
      change(5, 'adn', 'online', 'unread'),
      change(10, 'adn', 'unread', 'online'),
    ]);
  });

  it('sai com 2 na hora se já estiver fora, ou se uma API ficar sem leitura', async () => {
    expect(await watchNfse([down(0)]).done).toBe(EXIT_PROBLEM);
    const { done, out } = watchNfse([up(0), file([SEFIN, { ...ADN, unread: true }], at(5))]);
    expect(await done).toBe(EXIT_PROBLEM);
    expect(out[1]).toContain('ADN (Ambiente de Dados Nacional): No ar → Sem leitura');
  });

  it('com --until-ok, espera os dois voltarem, e o ambiente de testes não conta', async () => {
    const back = file([SEFIN, ADN, { ...RESTRITA, status: 'offline' }], at(5));
    const { done, out, err } = watchNfse([down(0), file([SEFIN], at(2)), back], '--until-ok');
    expect(await done).toBe(EXIT_OK);
    expect(err[0]).toContain('Esperando NFS-e Nacional voltar ao normal');
    expect(out[2]).toContain('ADN (Ambiente de Dados Nacional): No ar → Sem leitura');
    expect(out[out.length - 1]).toBe('NFS-e Nacional: tudo no ar.');
  });

  it('a leitura velha encerra a vigia, dizendo que não é queda confirmada', async () => {
    const { done, err } = watchNfse([up(0)]);
    expect(await done).toBe(EXIT_PROBLEM);
    expect(err.join('\n')).toContain('não é uma queda confirmada da NFS-e.');
  });

  it('--max-wait e as falhas seguidas valem igual', async () => {
    expect(await watchNfse([up(0)], '--max-wait', '10').done).toBe(EXIT_OK);
    expect(await watchNfse([down(0)], '--until-ok', '--max-wait', '10').done).toBe(EXIT_PROBLEM);
    expect(await watchNfse(['fail']).done).toBe(EXIT_ERROR);
  });
});
