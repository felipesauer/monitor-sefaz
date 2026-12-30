import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSourceHealth, planSourceIssue } from './newsSourceHealth.js';

/**
 * Lê o estado das fontes de notícias e escreve o que o `collect.yml` deve fazer com a issue:
 * `action`, `title`, `body.md` e `comment.md`, cada um em um arquivo, como o `endpoint-issue`.
 *
 * Uso: news-source-issue <news-sources.json> <corpo-da-issue-aberta.md> <pasta-de-saida>
 * O segundo arquivo não existe quando não há issue aberta.
 */
const [healthFile, openIssueFile, outDir] = process.argv.slice(2);
if (!healthFile || !openIssueFile || !outDir) {
  console.error('Uso: news-source-issue <news-sources.json> <corpo-da-issue.md> <pasta-de-saida>');
  process.exit(2);
}

const openIssueBody = existsSync(openIssueFile) ? readFileSync(openIssueFile, 'utf8') : null;
const health = existsSync(healthFile) ? loadSourceHealth(healthFile) : null;
const plan = planSourceIssue(health, openIssueBody, Date.now());

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'action'), plan.action);
writeFileSync(join(outDir, 'title'), plan.title);
writeFileSync(join(outDir, 'body.md'), plan.body);
writeFileSync(join(outDir, 'comment.md'), plan.comment);
