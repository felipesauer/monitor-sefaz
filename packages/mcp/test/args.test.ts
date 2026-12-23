import { describe, expect, it } from 'vitest';
import { parseStdioArgs } from '../src/args.js';
import { DEFAULT_SITE_URL } from '../src/index.js';

describe('parseStdioArgs', () => {
  it('lê o endereço da linha de comando, do ambiente ou o padrão', () => {
    expect(parseStdioArgs([])).toEqual({ kind: 'serve', url: DEFAULT_SITE_URL });
    expect(parseStdioArgs(['--url', 'http://a/'], 'http://b/')).toMatchObject({ url: 'http://a/' });
    expect(parseStdioArgs(['--url=http://a/'])).toMatchObject({ url: 'http://a/' });
    expect(parseStdioArgs([], 'http://b/')).toMatchObject({ url: 'http://b/' });
  });

  it('recusa o endereço que falta ou não serve, sem repeti-lo', () => {
    expect(parseStdioArgs(['--url'])).toMatchObject({ kind: 'error' });
    expect(parseStdioArgs(['--url='])).toMatchObject({ kind: 'error' });
    const bad = parseStdioArgs(['--url', 'localhost:3333']);
    expect(bad).toMatchObject({ kind: 'error' });
    expect(JSON.stringify(bad)).toContain('--url');
    expect(JSON.stringify(bad)).not.toContain('3333');
    expect(JSON.stringify(parseStdioArgs([], 'x'))).toContain('MONITOR_SEFAZ_URL');
  });

  it('mostra a ajuda e a versão', () => {
    expect(parseStdioArgs(['--help'])).toEqual({ kind: 'help' });
    expect(parseStdioArgs(['-v'])).toEqual({ kind: 'version' });
  });
});
