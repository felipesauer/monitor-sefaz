import { formatOverview, formatUf } from './format.js';
import { DEFAULT_SITE_URL, UFS, fetchStatus, servicesOf } from './status.js';

/** Saída de `0`: tudo operacional; `1`: erro de uso ou de leitura; `2`: algo fora do normal. */
export const EXIT_OK = 0;
export const EXIT_ERROR = 1;
export const EXIT_PROBLEM = 2;

export interface RunIO {
  fetch: typeof fetch;
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Cores ANSI ligadas (terminal interativo, sem NO_COLOR). */
  color: boolean;
  version: string;
}

export const HELP = `Monitor SEFAZ no terminal

Uso:
  monitor-sefaz status [UF] [--json] [--url <site>]

Exemplos:
  npx @monitor-sefaz/cli status MT    estado da NF-e, NFC-e, CT-e e MDF-e em MT
  npx @monitor-sefaz/cli status       UFs com algum serviço fora do normal

Opções:
  --json         imprime os serviços em JSON
  --url <site>   lê de outra instância do Monitor SEFAZ
  -h, --help     esta ajuda
  -v, --version  versão do CLI

Código de saída: 0 tudo operacional, 2 algum serviço fora do normal, 1 erro.`;

interface Args {
  command?: string;
  uf?: string;
  json: boolean;
  url: string;
  help: boolean;
  version: boolean;
}

export function parseArgs(argv: readonly string[]): Args | string {
  const args: Args = { json: false, url: DEFAULT_SITE_URL, help: false, version: false };
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === '--json') args.json = true;
    else if (a === '-h' || a === '--help') args.help = true;
    else if (a === '-v' || a === '--version') args.version = true;
    else if (a === '--url') {
      const next = argv[++i];
      if (!next) return 'faltou o endereço depois de --url';
      args.url = next;
    } else if (a.startsWith('--url=')) args.url = a.slice('--url='.length);
    else if (a.startsWith('-')) return `opção desconhecida: ${a}`;
    else positional.push(a);
  }
  [args.command, args.uf] = positional;
  if (positional.length > 2) return 'argumentos demais';
  return args;
}

export async function run(argv: readonly string[], io: RunIO): Promise<number> {
  const args = parseArgs(argv);
  if (typeof args === 'string') {
    io.stderr(`${args}\n\n${HELP}`);
    return EXIT_ERROR;
  }
  if (args.version) {
    io.stdout(io.version);
    return EXIT_OK;
  }
  if (args.help || !args.command) {
    io.stdout(HELP);
    return EXIT_OK;
  }
  if (args.command !== 'status') {
    io.stderr(`comando desconhecido: ${args.command}\n\n${HELP}`);
    return EXIT_ERROR;
  }
  const uf = args.uf?.toUpperCase();
  if (uf !== undefined && !(UFS as readonly string[]).includes(uf)) {
    io.stderr(`UF inválida: ${args.uf}. Use a sigla, por exemplo MT.`);
    return EXIT_ERROR;
  }

  let snapshot;
  try {
    snapshot = await fetchStatus(args.url, io.fetch);
  } catch (err) {
    io.stderr(`Não foi possível ler o status: ${err instanceof Error ? err.message : String(err)}`);
    return EXIT_ERROR;
  }

  const scope = uf ? servicesOf(snapshot, uf) : snapshot.services;
  if (args.json) {
    io.stdout(JSON.stringify({ generatedAt: snapshot.generatedAt, services: scope }, null, 2));
  } else {
    const opts = { color: io.color };
    io.stdout(uf ? formatUf(snapshot, uf, opts) : formatOverview(snapshot, opts));
  }
  return scope.some((s) => s.state !== 'OPERATIONAL') ? EXIT_PROBLEM : EXIT_OK;
}
