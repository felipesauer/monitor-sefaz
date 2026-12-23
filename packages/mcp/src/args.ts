import { DEFAULT_SITE_URL } from './data.js';

export const HELP = `Servidor MCP do Monitor SEFAZ (stdio)

Uso:
  monitor-sefaz-mcp [--url <site>]

Opções:
  --url <site>    lê de outra instância do Monitor SEFAZ (ou MONITOR_SEFAZ_URL)
  -h, --help      esta ajuda
  -v, --version   versão do servidor

Quem abre este processo é o assistente: veja como configurar em
https://www.npmjs.com/package/@monitor-sefaz/mcp`;

export type StdioArgs =
  | { kind: 'help' }
  | { kind: 'version' }
  | { kind: 'error'; message: string }
  | { kind: 'serve'; url: string };

function isSiteUrl(url: string): boolean {
  return URL.canParse(url) && /^https?:$/.test(new URL(url).protocol);
}

/** O que a linha de comando pede. Opção desconhecida é ignorada, como antes. */
export function parseStdioArgs(argv: readonly string[], envUrl?: string): StdioArgs {
  if (argv.includes('-h') || argv.includes('--help')) return { kind: 'help' };
  if (argv.includes('-v') || argv.includes('--version')) return { kind: 'version' };
  const i = argv.indexOf('--url');
  const inline = argv.find((a) => a.startsWith('--url='))?.slice('--url='.length);
  const flag = i >= 0 ? (argv[i + 1] ?? '') : inline;
  if (flag === '') return { kind: 'error', message: 'faltou o endereço depois de --url' };
  const url = flag ?? (envUrl || DEFAULT_SITE_URL);
  if (!isSiteUrl(url)) {
    const where = flag === undefined ? 'MONITOR_SEFAZ_URL' : '--url';
    return {
      kind: 'error',
      message: `endereço inválido em ${where}: use o endereço completo, com http:// ou https://`,
    };
  }
  return { kind: 'serve', url };
}
