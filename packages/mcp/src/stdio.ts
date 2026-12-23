#!/usr/bin/env node
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { HELP, parseStdioArgs } from './args.js';
import { siteDataSource } from './data.js';
import { createMcpServer, handleLine } from './server.js';

/**
 * Servidor MCP por stdio, para o Claude Desktop, o Claude Code, o Cursor e
 * outros clientes que abrem o servidor como um processo local. Uma mensagem
 * JSON por linha na entrada, uma resposta por linha na saída; o log vai para o
 * stderr, nunca para o stdout.
 */
const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

const args = parseStdioArgs(process.argv.slice(2), process.env.MONITOR_SEFAZ_URL);

if (args.kind === 'help') process.stdout.write(`${HELP}\n`);
else if (args.kind === 'version') process.stdout.write(`${version}\n`);
else if (args.kind === 'error') {
  process.stderr.write(`monitor-sefaz-mcp: ${args.message}\n`);
  process.exitCode = 1;
} else serve(args.url);

function serve(url: string): void {
  // O assistente que fecha a saída encerrou a conversa: não é um erro a mostrar.
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code !== 'EPIPE') throw err;
    process.exit(0);
  });
  const server = createMcpServer({ data: siteDataSource(url), version });
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });

  lines.on('line', (line) => {
    if (!line.trim()) return;
    void handleLine(server, line).then(
      (reply) => {
        if (reply !== null) process.stdout.write(`${JSON.stringify(reply)}\n`);
      },
      (err: unknown) => {
        process.stderr.write(
          `monitor-sefaz-mcp: ${err instanceof Error ? err.message : String(err)}\n`
        );
      }
    );
  });
}
