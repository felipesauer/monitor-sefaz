import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planIssue, type Probe } from './endpointCheck.js';

/**
 * Lê o relatório do `endpoint-check` e escreve o que o workflow deve fazer com a
 * issue: `action`, `title`, `body.md` e `comment.md`, cada um em um arquivo. Quem
 * fala com o GitHub é o `endpoint-check.yml`, pelo `gh`.
 *
 * Uso: endpoint-issue <relatorio.json> <corpo-da-issue-aberta.md> <pasta-de-saida>
 * O segundo arquivo não existe quando não há issue aberta.
 */
const [reportFile, openIssueFile, outDir] = process.argv.slice(2);
if (!reportFile || !openIssueFile || !outDir) {
  console.error('Uso: endpoint-issue <relatorio.json> <corpo-da-issue.md> <pasta-de-saida>');
  process.exit(2);
}

const probes = JSON.parse(readFileSync(reportFile, 'utf8')) as Probe[];
const openIssueBody = existsSync(openIssueFile) ? readFileSync(openIssueFile, 'utf8') : null;
const plan = planIssue(probes, openIssueBody, process.env.RUN_URL ?? '');

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'action'), plan.action);
writeFileSync(join(outDir, 'title'), plan.title);
writeFileSync(join(outDir, 'body.md'), plan.body);
writeFileSync(join(outDir, 'comment.md'), plan.comment);
