/**
 * Regrava `docs/decisoes/` a partir do registro do mnema em `.mnema/`: os
 * arquivos `adr-*.md` saem do `mnema export --madr` e o README.md, o índice em
 * português, de src/lib/decisions.ts.
 *
 * Com `--check`, não grava nada: só diz o que está desatualizado e sai com 1
 * (é o que o workflow decisoes.yml roda).
 *
 * Exige o comando `mnema` (`npm install -g @mnema/code`), que pede Node 24.
 */
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const check = process.argv.includes('--check');
const root = fileURLToPath(new URL('../../../', import.meta.url));
const target = join(root, 'docs/decisoes');
const isAdr = (name) => /^adr-.+\.md$/.test(name);

const exported = mkdtempSync(join(tmpdir(), 'monitor-sefaz-decisoes-'));
const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true, ws: false },
});

try {
  const run = spawnSync('mnema', ['export', '--madr', exported], { cwd: root, encoding: 'utf8' });
  if (run.error || run.status !== 0) {
    console.error(run.error?.message ?? run.stderr);
    console.error(
      'Falhou o `mnema export --madr`. Instale com `npm install -g @mnema/code` (Node 24).'
    );
    process.exitCode = 1;
  } else {
    const { parseMadr, renderDecisionsIndex, DECISIONS_COMMAND } =
      await server.ssrLoadModule('/src/lib/decisions.ts');

    const next = new Map(
      readdirSync(exported)
        .filter(isAdr)
        .map((name) => [name, readFileSync(join(exported, name), 'utf8')])
    );
    const entries = [...next].map(([name, content]) => parseMadr(name, content));
    next.set('README.md', renderDecisionsIndex(entries));

    const current = new Map(
      existsSync(target)
        ? readdirSync(target)
            .filter((name) => isAdr(name) || name === 'README.md')
            .map((name) => [name, readFileSync(join(target, name), 'utf8')])
        : []
    );

    const stale = [...current.keys()].filter((name) => !next.has(name));
    const changed = [...next].filter(([name, content]) => current.get(name) !== content);

    if (stale.length === 0 && changed.length === 0) {
      console.log(`docs/decisoes: em dia (${entries.length} decisões).`);
    } else if (check) {
      for (const name of stale) console.error(`sobrando: docs/decisoes/${name}`);
      for (const [name] of changed) console.error(`desatualizado: docs/decisoes/${name}`);
      console.error(`docs/decisoes desatualizado: rode \`${DECISIONS_COMMAND}\` e commite.`);
      process.exitCode = 1;
    } else {
      mkdirSync(target, { recursive: true });
      for (const name of stale) rmSync(join(target, name));
      for (const [name, content] of changed) writeFileSync(join(target, name), content);
      console.log(
        `docs/decisoes: ${changed.length} gravado(s), ${stale.length} removido(s), ${entries.length} decisões.`
      );
    }
  }
} finally {
  await server.close();
  rmSync(exported, { recursive: true, force: true });
}
