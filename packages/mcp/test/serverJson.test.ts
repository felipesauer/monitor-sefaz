import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface PackageJson {
  name: string;
  version: string;
  mcpName: string;
}

interface ServerJson {
  name: string;
  description: string;
  version: string;
  packages: { registryType: string; identifier: string; version: string }[];
}

const read = <T>(file: string): T =>
  JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')) as T;

describe('server.json do registro oficial de MCP', () => {
  const pkg = read<PackageJson>('package.json');
  const server = read<ServerJson>('server.json');

  it('usa o mesmo nome do mcpName, que o registro confere no pacote do npm', () => {
    expect(server.name).toBe(pkg.mcpName);
    expect(pkg.mcpName.startsWith('io.github.felipesauer/')).toBe(true);
  });

  it('aponta para este pacote do npm na mesma versão do package.json', () => {
    expect(server.version).toBe(pkg.version);
    expect(server.packages).toEqual([
      expect.objectContaining({ registryType: 'npm', identifier: pkg.name, version: pkg.version }),
    ]);
  });

  it('cabe no limite de 100 caracteres da descrição do registro', () => {
    expect(server.description.length).toBeLessThanOrEqual(100);
  });

  it('o release lê a saída da action pelo nome que ela usa', () => {
    const workflow = readFileSync(
      new URL('../../../.github/workflows/release.yml', import.meta.url),
      'utf8'
    );
    // A v2 da changesets/action trocou `publishedPackages` por `published-packages`.
    expect(workflow).toContain('steps.changesets.outputs.published-packages');
    expect(workflow).not.toContain('outputs.publishedPackages');
  });
});
