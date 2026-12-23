#!/usr/bin/env node
import { createRequire } from 'node:module';
import { exitOnBrokenPipe, exitWhenWritten } from './pipe.js';
import { run } from './run.js';

const { version } = createRequire(import.meta.url)('../package.json') as { version: string };

exitOnBrokenPipe([process.stdout, process.stderr]);

process.exitCode = await run(process.argv.slice(2), {
  fetch,
  stdout: (text) => process.stdout.write(`${text}\n`),
  stderr: (text) => process.stderr.write(`${text}\n`),
  color: process.stdout.isTTY === true && !process.env.NO_COLOR,
  version,
});

await exitWhenWritten([process.stdout, process.stderr]);
