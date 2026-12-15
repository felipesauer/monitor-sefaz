import { describe, expect, it } from 'vitest';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, formatUf, parseArgs, run } from '../src/index.js';
import { SNAPSHOT, fakeFetch, makeIO } from './helpers.js';

const allOk = {
  ...SNAPSHOT,
  services: SNAPSHOT.services.map((s) => ({ ...s, state: 'OPERATIONAL' as const })),
};

describe('run status UF', () => {
  it('mostra um documento por linha e sai com 2 quando algo está fora', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    const code = await run(['status', 'mt'], io);
    expect(code).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('SEFAZ-MT · atualizado às 13:00 (Brasília)');
    expect(text).toMatch(/NF-e\s+Operacional/);
    expect(text).toMatch(/CT-e\s+Indisponível\s+cStat 108/);
    expect(text.indexOf('NF-e')).toBeLessThan(text.indexOf('CT-e'));
  });

  it('sai com 0 quando tudo está operacional', async () => {
    const { io } = makeIO(fakeFetch(allOk));
    expect(await run(['status', 'MT'], io)).toBe(EXIT_OK);
  });

  it('avisa quando a UF não tem leitura', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['status', 'AC'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).toContain('Sem leitura para esta UF.');
  });

  it('recusa UF inválida', async () => {
    const { io, err } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['status', 'XX'], io)).toBe(EXIT_ERROR);
    expect(err.join('\n')).toContain('UF inválida: XX');
  });
});

describe('run status sem UF', () => {
  it('lista só as UFs com problema', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['status'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('MT  CT-e indisponível');
    expect(text).not.toContain('SP ');
    expect(text).toContain('26 outras UFs operam normalmente.');
  });

  it('diz quando todas operam normalmente', async () => {
    const { io, out } = makeIO(fakeFetch(allOk));
    expect(await run(['status'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).toContain('Todas as 27 UFs operando normalmente.');
  });
});

describe('run --json', () => {
  it('imprime só os serviços da UF pedida', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    await run(['status', 'SP', '--json'], io);
    const parsed = JSON.parse(out.join('')) as { services: { uf: string }[] };
    expect(parsed.services.map((s) => s.uf)).toEqual(['SP']);
  });
});

describe('run, erros e ajuda', () => {
  it('sai com 1 quando o site não responde', async () => {
    const failing = (async () => {
      throw new Error('sem rede');
    }) as unknown as typeof fetch;
    const { io, err } = makeIO(failing);
    expect(await run(['status', 'MT'], io)).toBe(EXIT_ERROR);
    expect(err.join('\n')).toContain('Não foi possível ler o status: sem rede');
  });

  it('mostra ajuda, versão e recusa comando desconhecido', async () => {
    const { io, out, err } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run([], io)).toBe(EXIT_OK);
    expect(out.pop()).toContain('Uso:');
    expect(await run(['--version'], io)).toBe(EXIT_OK);
    expect(out.pop()).toBe('9.9.9');
    expect(await run(['ping'], io)).toBe(EXIT_ERROR);
    expect(err.pop()).toContain('comando desconhecido: ping');
  });
});

describe('parseArgs', () => {
  it('lê --url nas duas formas e recusa opção desconhecida', () => {
    expect(parseArgs(['status', '--url', 'https://a/'])).toMatchObject({ url: 'https://a/' });
    expect(parseArgs(['status', '--url=https://b/'])).toMatchObject({ url: 'https://b/' });
    expect(parseArgs(['status', '--url'])).toBe('faltou o endereço depois de --url');
    expect(parseArgs(['--x'])).toBe('opção desconhecida: --x');
  });
});

describe('formatUf', () => {
  it('pinta os estados só com cor ligada', () => {
    expect(formatUf(SNAPSHOT, 'MT', { color: true })).toContain('\x1b[31mIndisponível');
    expect(formatUf(SNAPSHOT, 'MT', { color: false })).not.toContain('\x1b[');
  });
});
