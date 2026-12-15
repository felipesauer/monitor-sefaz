// Confere os relatórios do Lighthouse de uma pasta contra os mínimos do CI.
// Usa a mediana das rodadas de cada página e perfil, como o lighthouse-summary.
// Acessibilidade, boas práticas e SEO abaixo do mínimo falham o job; desempenho
// só avisa, porque no runner do Actions ele varia demais para barrar um PR.
// Uso: node lighthouse-check.mjs <pasta>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const dir = process.argv[2];
if (!dir) throw new Error('uso: node lighthouse-check.mjs <pasta>');

/** Mínimos, de 0 a 100. `fail: false` só gera aviso. */
const RULES = [
  { category: 'accessibility', label: 'Acessibilidade', min: 95, fail: true },
  { category: 'best-practices', label: 'Boas práticas', min: 90, fail: true },
  { category: 'seo', label: 'SEO', min: 95, fail: true },
  { category: 'performance', label: 'Desempenho', min: 70, fail: false },
];

const median = (values) => {
  const sorted = values.filter((v) => typeof v === 'number').sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const groups = new Map();
for (const file of readdirSync(dir).filter((f) => /-(mobile|desktop)-\d+\.json$/.test(f))) {
  const key = file.replace(/-\d+\.json$/, '');
  const list = groups.get(key) ?? [];
  list.push(JSON.parse(readFileSync(join(dir, file), 'utf8')));
  groups.set(key, list);
}

if (groups.size === 0) {
  console.log('::error::nenhum relatório do Lighthouse foi gerado');
  process.exit(1);
}

let failed = false;
for (const [key, reports] of [...groups.entries()].sort()) {
  for (const rule of RULES) {
    const value = median(
      reports.map((r) => {
        const score = r.categories?.[rule.category]?.score;
        return typeof score === 'number' ? score * 100 : null;
      })
    );
    if (value === null || value >= rule.min) continue;
    const level = rule.fail ? 'error' : 'warning';
    console.log(`::${level}::${key}: ${rule.label} ${value.toFixed(0)} (mínimo ${rule.min})`);
    if (rule.fail) {
      failed = true;
      // As auditorias que puxaram a nota para baixo, para não precisar baixar o relatório.
      const refs = reports[0].categories?.[rule.category]?.auditRefs ?? [];
      for (const ref of refs) {
        const audit = reports[0].audits?.[ref.id];
        if (ref.weight > 0 && typeof audit?.score === 'number' && audit.score < 1) {
          console.log(`  - ${ref.id}: ${audit.title}`);
          // Os elementos apontados, com o trecho do HTML, até 8 por auditoria.
          for (const item of (audit.details?.items ?? []).slice(0, 8)) {
            const node = item.node ?? {};
            const where = node.selector ?? '';
            const snippet = (node.snippet ?? '').replace(/\s+/g, ' ').slice(0, 160);
            const why = (node.explanation ?? '')
              .replace(/\s+/g, ' ')
              .replace('Fix any of the following: ', '')
              .slice(0, 200);
            if (where || snippet) console.log(`      ${where} ${snippet} ${why}`.trimEnd());
          }
        }
      }
    }
  }
}

// Auditorias de acessibilidade abaixo de 100 mesmo com a nota dentro do mínimo:
// só aviso, para ver o que falta sem baixar o relatório.
for (const [key, reports] of [...groups.entries()].sort()) {
  for (const ref of reports[0].categories?.accessibility?.auditRefs ?? []) {
    const audit = reports[0].audits?.[ref.id];
    if (ref.weight > 0 && typeof audit?.score === 'number' && audit.score < 1) {
      const items = audit.details?.items ?? [];
      const where = items
        .slice(0, 6)
        .map((item) => item.node?.selector ?? '')
        .filter(Boolean)
        .join(' | ');
      // O motivo do primeiro elemento, que costuma valer para os demais.
      const why = (items[0]?.node?.explanation ?? '')
        .replace(/\s+/g, ' ')
        .replace('Fix any of the following: ', '')
        .slice(0, 240);
      console.log(`::notice::${key}: ${ref.id} (${items.length}) ${where} ${why}`.trimEnd());
    }
  }
}

if (failed) process.exit(1);
console.log('Lighthouse dentro dos mínimos.');
