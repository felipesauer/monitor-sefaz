// @vitest-environment node
// Lê os workflows e os package.json do disco: o URL do jsdom não serve para o fs.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');

/** Os pacotes de `packages/` nas `dependencies` de um package.json. */
function workspaceDependencies(dir: string): string[] {
  const { dependencies = {} } = JSON.parse(read(`${dir}/package.json`)) as {
    dependencies?: Record<string, string>;
  };
  return Object.entries(dependencies)
    .filter(([, version]) => version.startsWith('workspace:'))
    .map(([name]) => name.replace('@monitor-sefaz/', ''));
}

/** Os pacotes que os apps usam, direto ou por meio de outro pacote. */
function packagesUsedBy(apps: readonly string[]): string[] {
  const used = new Set<string>();
  const pending = apps.flatMap((app) => workspaceDependencies(`apps/${app}`));
  while (pending.length > 0) {
    const name = pending.pop()!;
    if (used.has(name)) continue;
    used.add(name);
    pending.push(...workspaceDependencies(`packages/${name}`));
  }
  return [...used].sort();
}

/** Os caminhos de `on.push.paths` que ficam em `packages/`. */
function packagePaths(workflow: string): string[] {
  const paths = read(`.github/workflows/${workflow}`).match(/\n {4}paths:\n((?: {6}.*\n)+)/)?.[1];
  expect(paths, `${workflow} sem on.push.paths`).toBeDefined();
  return [...paths!.matchAll(/^ {6}- '(packages\/[^']*)'$/gm)].map((m) => m[1]!).sort();
}

describe('Workflows de publicação', () => {
  it.each([
    ['deploy-pages.yml', ['web']],
    ['deploy-worker.yml', ['worker']],
    // A imagem serve a API, com o dashboard dentro.
    ['docker-publish.yml', ['api', 'web']],
  ])('%s roda com os pacotes que usa, e só com eles', (workflow, apps) => {
    expect(packagePaths(workflow)).toEqual(
      packagesUsedBy(apps).map((name) => `packages/${name}/**`)
    );
  });
});
