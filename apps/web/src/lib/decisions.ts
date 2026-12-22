/**
 * Índice em português das decisões do projeto, em `docs/decisions/README.md`.
 *
 * Os arquivos `adr-*.md` da pasta saem do `mnema export --madr` (o registro fica
 * em `.mnema/`); aqui só se lê o cabeçalho de cada um para montar a lista e dar
 * o nome do arquivo. O script `scripts/update-decisions.js` chama o mnema e
 * grava o resultado.
 */

export type DecisionStatus = 'accepted' | 'proposed' | 'rejected' | 'superseded';

export interface DecisionEntry {
  /** Nome do arquivo: o que o mnema deu ao ler, e o da pasta depois de `withFileNames`. */
  readonly file: string;
  /** Rótulo do registro, como `ADR-49`. Pode se repetir entre decisões antigas. */
  readonly label: string;
  readonly title: string;
  readonly status: DecisionStatus;
  /** Rótulo da decisão que substituiu esta, quando `status` é `superseded`. */
  readonly supersededBy?: string;
  /** Dia da decisão (AAAA-MM-DD). */
  readonly date: string;
  /** Id da decisão no mnema, para `mnema show <id>`. */
  readonly id: string;
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

function field(frontmatter: string, name: string): string | undefined {
  const match = new RegExp(`^${name}:\\s*(.+)$`, 'm').exec(frontmatter);
  return match?.[1]?.trim();
}

/** Lê um arquivo MADR gerado pelo mnema. Lança se faltar o cabeçalho esperado. */
export function parseMadr(file: string, content: string): DecisionEntry {
  const frontmatter = FRONTMATTER.exec(content)?.[1];
  if (frontmatter === undefined) throw new Error(`${file}: sem cabeçalho (frontmatter)`);
  const rawStatus = field(frontmatter, 'status');
  const date = field(frontmatter, 'date');
  const id = field(frontmatter, 'mnema-decision');
  const title = /^# (.+)$/m.exec(content.slice(frontmatter.length))?.[1]?.trim();
  const number = /^adr-(\d+)-/.exec(file)?.[1];
  if (!rawStatus || !date || !id || !title || !number) {
    throw new Error(
      `${file}: cabeçalho incompleto (status, date, mnema-decision, título ou número)`
    );
  }
  const superseded = /^superseded by (ADR-\d+)$/i.exec(rawStatus);
  const status = superseded ? 'superseded' : rawStatus;
  if (!['accepted', 'proposed', 'rejected', 'superseded'].includes(status)) {
    throw new Error(`${file}: estado desconhecido "${rawStatus}"`);
  }
  return {
    file,
    label: `ADR-${number}`,
    title,
    status: status as DecisionStatus,
    ...(superseded?.[1] ? { supersededBy: superseded[1] } : {}),
    date,
    id,
  };
}

const labelNumber = (label: string): number => Number(label.replace('ADR-', ''));

/**
 * Dá a cada decisão o nome do arquivo na pasta: `adr-049.md`. O mnema nomeia
 * pelo título, que é em português, e nomes de arquivo aqui são em inglês. Um
 * rótulo repetido (decisões antigas, de antes de o registro ser unificado) leva
 * o começo do id, como `adr-001-01a17a19.md`. Lança se dois nomes coincidirem.
 */
export function withFileNames(entries: readonly DecisionEntry[]): DecisionEntry[] {
  const perLabel = new Map<string, number>();
  for (const e of entries) perLabel.set(e.label, (perLabel.get(e.label) ?? 0) + 1);
  const named = entries.map((e) => {
    const number = String(labelNumber(e.label)).padStart(3, '0');
    const suffix = (perLabel.get(e.label) ?? 0) > 1 ? `-${e.id.slice(0, 8)}` : '';
    return { ...e, file: `adr-${number}${suffix}.md` };
  });
  const seen = new Set<string>();
  for (const e of named) {
    if (seen.has(e.file)) throw new Error(`dois arquivos com o nome ${e.file}`);
    seen.add(e.file);
  }
  return named;
}

/** Mais nova primeiro: o número do rótulo, e o arquivo para desempatar repetidos. */
function byNewest(a: DecisionEntry, b: DecisionEntry): number {
  return labelNumber(b.label) - labelNumber(a.label) || a.file.localeCompare(b.file);
}

/** Texto seguro dentro de uma célula de tabela markdown. */
const cell = (text: string): string => text.replace(/\|/g, '\\|');

interface Column {
  readonly header: string;
  readonly value: (entry: DecisionEntry) => string;
}

const DATE: Column = { header: 'Data', value: (e) => e.date };
const SUCCESSOR: Column = { header: 'Substituída por', value: (e) => e.supersededBy ?? '' };

function table(entries: readonly DecisionEntry[], last: Column): string {
  const rows = [...entries]
    .sort(byNewest)
    .map((e) => `| [${e.label}](${e.file}) | ${cell(e.title)} | ${last.value(e)} |`);
  return [`| Decisão | Assunto | ${last.header} |`, '| --- | --- | --- |', ...rows].join('\n');
}

export const DECISIONS_COMMAND = 'pnpm --filter @monitor-sefaz/web decisions';

/** O `README.md` de `docs/decisions/`, a partir dos arquivos MADR da pasta. */
export function renderDecisionsIndex(entries: readonly DecisionEntry[]): string {
  const of = (status: DecisionStatus) => entries.filter((e) => e.status === status);
  const accepted = of('accepted');
  const superseded = of('superseded');
  const proposed = of('proposed');
  const rejected = of('rejected');

  const counts = [
    `${accepted.length} em vigor`,
    `${superseded.length} substituídas`,
    ...(proposed.length ? [`${proposed.length} aguardando aceite`] : []),
    ...(rejected.length ? [`${rejected.length} recusadas`] : []),
  ].join(', ');

  const sections = [
    `## Em vigor\n\n${table(accepted, DATE)}`,
    ...(proposed.length ? [`## Aguardando aceite\n\n${table(proposed, DATE)}`] : []),
    ...(superseded.length ? [`## Substituídas\n\n${table(superseded, SUCCESSOR)}`] : []),
    ...(rejected.length ? [`## Recusadas\n\n${table(rejected, DATE)}`] : []),
  ];

  return `<!-- Gerado por \`${DECISIONS_COMMAND}\` a partir do registro em .mnema/. Não edite à mão. -->

# Decisões do projeto

Por que o Monitor SEFAZ é como é. Cada escolha que alguém poderia questionar (uma biblioteca, uma fonte de dados, um caminho recusado) fica registrada com o motivo e as alternativas que ficaram de fora.

Antes de propor uma mudança, veja aqui se o assunto já foi decidido. Discordar é bem-vindo: abra uma issue citando a decisão (por exemplo, "ADR-49") e o que mudou desde então.

${counts}.

${sections.join('\n\n')}

## De onde vem esta pasta

O registro fica em \`.mnema/\`, mantido com o [mnema](https://mnema.work): cada decisão é assinada e guardada no próprio repositório. Com o mnema ligado ao agente de IA (Claude Code, Codex, Copilot e outros), o agente recebe as decisões em vigor ao abrir a sessão, e as de cada arquivo ao editá-lo. É opcional: para contribuir, não precisa instalar nada.

Os arquivos \`adr-*.md\` saem do \`mnema export --madr\`, no formato [MADR](https://adr.github.io/madr/); por isso os títulos das seções de cada um estão em inglês. Notas registradas depois de uma decisão, como uma correção, ainda não aparecem neles: \`mnema show <id>\` mostra a decisão com tudo o que veio depois, e o id está no cabeçalho de cada arquivo.
`;
}
