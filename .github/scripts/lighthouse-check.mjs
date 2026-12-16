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

// Desempenho de cada página: as métricas e o que mais pesou, da rodada com a
// nota mediana. Só informa, para entender a variação sem baixar o relatório.
const METRICS = [
  'first-contentful-paint',
  'largest-contentful-paint',
  'total-blocking-time',
  'cumulative-layout-shift',
  'speed-index',
];
for (const [key, reports] of [...groups.entries()].sort()) {
  const scored = reports
    .filter((r) => typeof r.categories?.performance?.score === 'number')
    .sort((a, b) => a.categories.performance.score - b.categories.performance.score);
  const report = scored[Math.floor((scored.length - 1) / 2)];
  if (!report) continue;
  const all = scored.map((r) => Math.round(r.categories.performance.score * 100)).join('/');
  const metrics = METRICS.map((id) => report.audits?.[id])
    .filter(Boolean)
    .map((a) => `${a.title} ${a.displayValue ?? '?'}`)
    .join(' · ');
  console.log(`::notice::${key}: desempenho ${all} · ${metrics}`);
  // Auditorias sem peso na nota (diagnósticos e "insights") que não passaram.
  const weak = (report.categories.performance.auditRefs ?? [])
    .map((ref) => ({ ref, audit: report.audits?.[ref.id] }))
    .filter(
      ({ ref, audit }) =>
        !METRICS.includes(ref.id) &&
        audit &&
        typeof audit.score === 'number' &&
        audit.score < 0.9 &&
        audit.scoreDisplayMode !== 'informative'
    )
    .map(({ audit }) => `${audit.id}${audit.displayValue ? ` (${audit.displayValue})` : ''}`);
  if (weak.length) console.log(`  ${key}: a melhorar ${weak.slice(0, 12).join(', ')}`);
  for (const id of [
    'largest-contentful-paint-element',
    'lcp-breakdown-insight',
    'lcp-discovery-insight',
    'layout-shifts',
  ]) {
    const items = report.audits?.[id]?.details?.items ?? [];
    const flat = items.flatMap((item) => (item.items ? item.items : [item]));
    const parts = flat
      .map((item) =>
        item.node?.selector
          ? `elemento ${item.node.selector}${typeof item.score === 'number' ? ` (${item.score.toFixed(3)})` : ''}`
          : item.subpart || item.phase || item.label
            ? `${item.subpart ?? item.phase ?? item.label} ${Math.round(item.duration ?? item.timing ?? 0)} ms`
            : ''
      )
      .filter(Boolean)
      .slice(0, 6);
    if (parts.length) console.log(`  ${key}: ${id}: ${parts.join(' · ')}`);
  }
  // De onde vem cada mudança de layout: posição e tamanho do elemento na hora
  // do salto, o trecho do HTML e a causa que o Lighthouse aponta (fonte,
  // imagem sem tamanho, conteúdo injetado). O seletor sozinho não basta.
  for (const item of (report.audits?.['layout-shifts']?.details?.items ?? []).slice(0, 3)) {
    const rect = item.node?.boundingRect;
    const where = rect
      ? ` em y=${Math.round(rect.top)} h=${Math.round(rect.height)} w=${Math.round(rect.width)}`
      : '';
    const snippet = String(item.node?.snippet ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 140);
    const causes = (item.subItems?.items ?? [])
      .map((sub) => sub.cause ?? sub.extra?.value ?? '')
      .filter(Boolean)
      .slice(0, 3);
    console.log(
      `  ${key}: salto${where}${causes.length ? ` · causa ${causes.join(', ')}` : ''} · ${snippet}`
    );
  }
  const culprits = report.audits?.['cls-culprits-insight']?.details?.items ?? [];
  for (const group of culprits.slice(0, 2)) {
    const lines = (group.items ?? [group])
      .slice(0, 4)
      .map((i) => i.cause ?? i.label ?? i.node?.selector ?? '')
      .filter(Boolean);
    if (lines.length) console.log(`  ${key}: cls-culprits: ${lines.join(' · ')}`);
  }
  for (const id of [
    'bootup-time',
    'mainthread-work-breakdown',
    'render-blocking-insight',
    'network-dependency-tree-insight',
    'unused-javascript',
  ]) {
    const audit = report.audits?.[id];
    const items = (audit?.details?.items ?? []).slice(0, 5);
    if (!items.length) continue;
    const parts = items.map((item) => {
      const name = String(item.url ?? item.groupLabel ?? item.group ?? item.label ?? '')
        .replace(/^https?:\/\/[^/]+/, '')
        .slice(-60);
      const ms = item.total ?? item.duration ?? item.wastedMs ?? item.scripting;
      const kb = item.wastedBytes ?? item.transferSize;
      return `${name}${typeof ms === 'number' ? ` ${Math.round(ms)} ms` : ''}${typeof kb === 'number' ? ` ${Math.round(kb / 1024)} KB` : ''}`;
    });
    console.log(`  ${key}: ${id}: ${parts.join(' · ')}`);
  }
  // Quando o tempo de bloqueio acontece: as tarefas longas (início + duração,
  // em ms do carregamento simulado) ao lado de quando chegaram os JSONs de
  // dados. Separa a hidratação do redesenho que vem com o status.
  const tasks = (report.audits?.['long-tasks']?.details?.items ?? [])
    .slice()
    .sort((a, b) => (a.startTime ?? 0) - (b.startTime ?? 0))
    .slice(0, 10)
    .map((t) => {
      const name = String(t.url ?? '')
        .replace(/^https?:\/\/[^/]+/, '')
        .slice(-40);
      return `${Math.round(t.startTime ?? 0)}+${Math.round(t.duration ?? 0)} ${name}`.trimEnd();
    });
  if (tasks.length) console.log(`  ${key}: long-tasks: ${tasks.join(' · ')}`);
  const data = (report.audits?.['network-requests']?.details?.items ?? [])
    .filter((r) => /\/data\/|\.json(\?|$)/.test(String(r.url ?? '')))
    .slice(0, 8)
    .map((r) => {
      const name = String(r.url)
        .replace(/^https?:\/\/[^/]+/, '')
        .replace(/\?.*$/, '')
        .slice(-32);
      return `${name} ${Math.round(r.networkEndTime ?? r.endTime ?? 0)} ms`;
    });
  if (data.length) console.log(`  ${key}: dados: ${data.join(' · ')}`);
  const dom =
    report.audits?.['dom-size']?.numericValue ?? report.audits?.['dom-size-insight']?.numericValue;
  if (typeof dom === 'number') console.log(`  ${key}: elementos no DOM: ${Math.round(dom)}`);
}

if (failed) process.exit(1);
console.log('Lighthouse dentro dos mínimos.');

// Os saltos lidos do trace (gravado com --save-assets na 1ª rodada de cada
// página): quando cada um aconteceu, a nota e onde o elemento estava antes e
// depois, em pixels da tela. O relatório só guarda a posição final, que não diz
// se o elemento estava visível na hora do salto.
for (const file of readdirSync(dir).filter((f) => /-1-0\.trace\.json$/.test(f))) {
  const key = file.replace(/-1-0\.trace\.json$/, '');
  let events;
  try {
    const trace = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    events = (trace.traceEvents ?? trace).filter((e) => e.name === 'LayoutShift');
  } catch {
    continue;
  }
  const nav = events.length ? Math.min(...events.map((e) => e.ts)) : 0;
  const rect = (r) => (Array.isArray(r) ? `[x=${r[0]} y=${r[1]} w=${r[2]} h=${r[3]}]` : '?');
  for (const e of events.slice(0, 8)) {
    const data = e.args?.data ?? {};
    if (!data.score) continue;
    const nodes = (data.impacted_nodes ?? [])
      .slice(0, 3)
      .map((n) => `${rect(n.old_rect)}→${rect(n.new_rect)}`)
      .join(' ');
    console.log(
      `  ${key}: trace salto +${Math.round((e.ts - nav) / 1000)} ms nota ${data.score.toFixed(3)}${data.had_recent_input ? ' (após toque)' : ''} ${nodes}`
    );
  }
}
