import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

type Conditions = Record<string, string>;
interface Manifest {
  name: string;
  exports: Record<string, string>;
  publishConfig: { exports: Record<string, Conditions> };
}

const packagesDir = fileURLToPath(new URL('../../', import.meta.url));
const manifests = readdirSync(packagesDir).map(
  (dir) => JSON.parse(readFileSync(`${packagesDir}${dir}/package.json`, 'utf8')) as Manifest
);

describe('exports dos pacotes publicados', () => {
  it.each(manifests.map((m) => [m.name, m] as const))(
    '%s abre com import e com require',
    (_name, manifest) => {
      const published = manifest.publishConfig.exports;
      // Os mesmos caminhos que o repositório usa, trocados de src/ para dist/.
      expect(Object.keys(published)).toEqual(Object.keys(manifest.exports));
      for (const conditions of Object.values(published)) {
        // Só com "import", o require() falha com ERR_PACKAGE_PATH_NOT_EXPORTED (ADR-128).
        expect(Object.keys(conditions)).toEqual(['types', 'default']);
        expect(conditions.default).toMatch(/^\.\/dist\/.+\.js$/);
      }
    }
  );
});
