import { describe, expect, it, vi } from 'vitest';
import { UF_INFO } from '@monitor-sefaz/catalog';
import { EXIT_ERROR, EXIT_OK, EXIT_PROBLEM, formatUf, parseArgs, run } from '../src/index.js';
import { UF_NAMES, parseUf } from '../src/uf.js';
import { ALL_OK, NO_BPE, NOW, SNAPSHOT, fakeFetch, makeIO, withService } from './helpers.js';

describe('run status UF', () => {
  it('mostra um documento por linha e sai com 2 quando algo está fora', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    const code = await run(['status', 'mt'], io);
    expect(code).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('SEFAZ-MT · atualizado em 15/12/2026 às 13:00 (Brasília)');
    expect(text).toMatch(/NF-e\s+Operacional/);
    expect(text).toMatch(/CT-e\s+Indisponível\s+cStat 108/);
    expect(text.indexOf('NF-e')).toBeLessThan(text.indexOf('CT-e'));
  });

  it('sai com 0 quando tudo está operacional', async () => {
    const { io } = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', 'MT'], io)).toBe(EXIT_OK);
  });

  it('sai com 2 quando a UF não tem leitura', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['status', 'AC'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain('Sem leitura para esta UF.');
  });

  it('sai com 2 e diz qual documento sumiu da leitura', async () => {
    const { io, out } = makeIO(fakeFetch(withService('NFe:SP', null)));
    expect(await run(['status', 'SP'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain('Sem leitura: NF-e.');
  });

  it('o documento sem fonte pública na UF aparece como sem leitura, mas não muda o código', async () => {
    const { io, out } = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', 'MT'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).toContain('Sem leitura: NF3e.');
    const asked = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', 'MT', '--doc', 'nf3e'], asked.io)).toBe(EXIT_PROBLEM);
    expect(asked.out.join('\n')).toContain('Sem leitura de NF3e nesta UF.');
  });

  it('recusa UF inválida', async () => {
    const { io, err } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['status', 'XX'], io)).toBe(EXIT_ERROR);
    expect(err.join('\n')).toContain('UF inválida: XX');
  });

  it.each([
    ['Mato Grosso', 'MT'],
    ['São Paulo', 'SP'],
    ['Sao Paulo', 'SP'],
    ['SEFAZ-MT', 'MT'],
    ['sefaz sp', 'SP'],
  ])('aceita %s como %s', async (input, uf) => {
    const { io, out } = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', input], io)).not.toBe(EXIT_ERROR);
    expect(out.join('\n')).toContain(`SEFAZ-${uf}`);
  });

  it('mantém os nomes aceitos alinhados ao catálogo das 27 UFs', () => {
    expect(Object.keys(UF_NAMES)).toHaveLength(27);
    for (const [uf, info] of Object.entries(UF_INFO)) {
      expect(UF_NAMES[uf as keyof typeof UF_NAMES]).toBe(info.nome);
      expect(parseUf(info.nome)).toBe(uf);
    }
  });

  it('aceita o nome do estado também no watch', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    expect(await run(['watch', 'Mato Grosso'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain('SEFAZ-MT');
  });
});

describe('run status com opção do watch', () => {
  it.each(['--until-ok', '--interval=60', '--interval', '--max-wait=2', '--max-wait'])(
    'recusa %s antes da leitura',
    async (option) => {
      const fetchImpl = vi.fn(fakeFetch(ALL_OK));
      const { io, err } = makeIO(fetchImpl);
      const args = option.includes('=') || option === '--until-ok' ? [option] : [option, '60'];
      expect(await run(['status', 'MT', ...args], io)).toBe(EXIT_ERROR);
      expect(err.join('\n')).toContain(`${option.split('=')[0]} vale só no watch`);
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );
});

describe('run status sem UF', () => {
  it('lista só as UFs com problema', async () => {
    const down = withService('CTe:MT', { state: 'DOWN', cStat: 108 });
    const { io, out } = makeIO(fakeFetch(down));
    expect(await run(['status'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('MT  CT-e indisponível');
    expect(text).not.toContain('SP ');
    expect(text).toContain('26 outras UFs operam normalmente.');
  });

  it('diz quando todas operam normalmente', async () => {
    const { io, out } = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', '--doc', 'nfe'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).toContain('Todas as 27 UFs operando normalmente.');
    expect(out.join('\n')).not.toContain('Sem leitura');
  });

  it('sem nenhuma leitura do documento, não diz que está tudo normal e sai com 2', async () => {
    const { io, out } = makeIO(fakeFetch(NO_BPE));
    expect(await run(['status', '--doc', 'bpe'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).not.toContain('normalmente');
    expect(text).toContain('Nenhum serviço lido');
    expect(text).toContain('Sem leitura: BP-e nas 27 UFs.');
  });

  it('lista as UFs sem leitura de um documento que todas têm e sai com 2', async () => {
    const { io, out } = makeIO(fakeFetch(withService('NFe:SP', null)));
    expect(await run(['status', '--doc', 'nfe'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('Sem leitura: NF-e em SP.');
    expect(text).not.toContain('Todas as 27 UFs');
  });

  it('lista a UF sem fonte da NF3e, e as lidas no ar mantêm o 0', async () => {
    const nf3e = ALL_OK.services
      .filter((s) => s.document === 'NFe' && s.uf !== 'MT')
      .map((s) => ({ ...s, document: 'NF3e' }));
    const { io, out } = makeIO(fakeFetch({ ...ALL_OK, services: nf3e }));
    expect(await run(['status', '--doc', 'nf3e'], io)).toBe(EXIT_OK);
    const text = out.join('\n');
    expect(text).toContain('Tudo o que foi lido opera normalmente, em 26 UFs.');
    expect(text).toContain('Sem leitura: NF3e em MT.');
  });

  it('sem o BP-e em nenhuma UF, a leitura falhou e sai com 2', async () => {
    const { io } = makeIO(fakeFetch(NO_BPE));
    expect(await run(['status'], io)).toBe(EXIT_PROBLEM);
  });

  it('com o status vazio, sai com 2', async () => {
    const { io, out } = makeIO(fakeFetch({ ...ALL_OK, services: [] }));
    expect(await run(['status'], io)).toBe(EXIT_PROBLEM);
    expect(out.join('\n')).toContain('Nenhum serviço lido');
  });
});

describe('run com leitura velha', () => {
  const old = { ...ALL_OK, generatedAt: new Date(NOW - 3 * 86_400_000).toISOString() };

  it('mostra a data, avisa e sai com 2 depois de 20 minutos', async () => {
    const { io, out } = makeIO(fakeFetch(old));
    expect(await run(['status', 'MT'], io)).toBe(EXIT_PROBLEM);
    const text = out.join('\n');
    expect(text).toContain('atualizado em 12/12/2026 às 13:02 (Brasília)');
    expect(text).toContain('Atenção: esta leitura é de 3 dias atrás; a coleta pode estar parada.');
  });

  it('com 19 minutos ainda vale', async () => {
    const recent = { ...ALL_OK, generatedAt: new Date(NOW - 19 * 60_000).toISOString() };
    const { io, out } = makeIO(fakeFetch(recent));
    expect(await run(['status', 'MT'], io)).toBe(EXIT_OK);
    expect(out.join('\n')).not.toContain('Atenção');
  });

  it('no --json, o aviso vai para o stderr e o JSON segue inteiro', async () => {
    const { io, out, err } = makeIO(fakeFetch(old));
    expect(await run(['status', 'MT', '--json'], io)).toBe(EXIT_PROBLEM);
    expect(JSON.parse(out.join(''))).toMatchObject({ generatedAt: old.generatedAt });
    expect(err.join('\n')).toContain('esta leitura é de 3 dias atrás');
  });
});

describe('run --json', () => {
  it('imprime só os serviços da UF pedida', async () => {
    const { io, out } = makeIO(fakeFetch(SNAPSHOT));
    await run(['status', 'SP', '--json'], io);
    const parsed = JSON.parse(out.join('')) as { services: { uf: string }[] };
    expect(parsed.services.map((s) => s.uf)).toEqual(['SP']);
  });

  it('traz o que ficou sem leitura', async () => {
    const { io, out } = makeIO(fakeFetch(NO_BPE));
    expect(await run(['status', 'SP', '--doc', 'bpe', '--json'], io)).toBe(EXIT_PROBLEM);
    expect(JSON.parse(out.join(''))).toMatchObject({
      services: [],
      unread: [{ document: 'BPe', ufs: ['SP'] }],
    });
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

describe('run com --url inválida', () => {
  it.each(['localhost:3333', 'meu-monitor.exemplo.dev', 'ftp://exemplo.dev/'])(
    'recusa %s antes de ler, no status e no watch',
    async (url) => {
      const fetchImpl = vi.fn(fakeFetch(ALL_OK));
      for (const command of ['status', 'watch']) {
        const { io, out, err } = makeIO(fetchImpl);
        expect(await run([command, 'SP', '--url', url], io)).toBe(EXIT_ERROR);
        expect(err).toEqual([
          `Endereço inválido em --url: ${url}. Use o endereço completo, com http:// ou https://.`,
        ]);
        expect(out).toEqual([]);
      }
      expect(fetchImpl).not.toHaveBeenCalled();
    }
  );

  it('aceita http://localhost:3333', async () => {
    const { io } = makeIO(fakeFetch(ALL_OK));
    expect(await run(['status', 'SP', '--url', 'http://localhost:3333'], io)).toBe(EXIT_OK);
  });
});

describe('parseArgs', () => {
  it('recusa a opção repetida, em vez de ficar só com a última', () => {
    expect(parseArgs(['status', 'MT', '--doc', 'cte', '--doc=nfe'])).toBe(
      '--doc apareceu mais de uma vez: use um valor só. Para vários documentos, rode uma vez para cada um.'
    );
    expect(parseArgs(['status', '--url', 'https://a.dev', '--url', 'https://b.dev'])).toBe(
      '--url apareceu mais de uma vez: use um valor só.'
    );
  });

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
