// Copia a versão do package.json para o server.json do registro oficial de MCP.
// Roda depois do `changeset version`, para a PR de versão já levar os dois iguais.
import { readFileSync, writeFileSync } from 'node:fs';

const pkgUrl = new URL('../package.json', import.meta.url);
const serverUrl = new URL('../server.json', import.meta.url);

const pkg = JSON.parse(readFileSync(pkgUrl, 'utf8'));
const server = JSON.parse(readFileSync(serverUrl, 'utf8'));

server.version = pkg.version;
for (const entry of server.packages) {
  if (entry.identifier === pkg.name) entry.version = pkg.version;
}

writeFileSync(serverUrl, `${JSON.stringify(server, null, 2)}\n`);
