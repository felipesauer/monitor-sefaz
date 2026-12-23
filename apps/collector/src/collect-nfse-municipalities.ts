import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  loadMunicipalities,
  loadMunicipalitiesState,
  shouldReadMunicipalities,
  updateMunicipalities,
} from './nfseMunicipalities.js';

/**
 * Atualiza o `nfse-municipalities.json`, que a busca de municípios da página da NFS-e lê.
 * Roda no `collect.yml` depois que o status já foi gravado no KV. Quase toda rodada só
 * confere a data e sai; a leitura acontece uma vez por semana.
 */
async function main(): Promise<void> {
  const dataDir = resolve(process.argv[2] ?? 'public/data');
  const path = join(dataDir, 'nfse-municipalities.json');
  const statePath = join(dataDir, 'nfse-municipalities-state.json');
  const published = loadMunicipalities(path);
  const state = loadMunicipalitiesState(statePath);
  const now = new Date();
  if (!shouldReadMunicipalities(published, state, now.getTime())) {
    console.log('Municípios da NFS-e: nada a ler nesta rodada.');
    return;
  }
  const update = await updateMunicipalities(published, state, now);
  if (update.ok && update.file) writeFileSync(path, JSON.stringify(update.file));
  writeFileSync(statePath, JSON.stringify(update.state));
  console[update.ok ? 'log' : 'warn'](`Municípios da NFS-e: ${update.note}`);
}

main().catch((err: unknown) => {
  console.warn(`Municípios da NFS-e: falhou (${err instanceof Error ? err.message : String(err)})`);
  process.exit(1);
});
