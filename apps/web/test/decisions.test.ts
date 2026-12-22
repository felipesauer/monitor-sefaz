import { describe, expect, it } from 'vitest';
import {
  parseMadr,
  renderDecisionsIndex,
  withFileNames,
  type DecisionEntry,
} from '../src/lib/decisions.js';

/** Um arquivo no formato que o `mnema export --madr` grava. */
const madr = (status: string, title: string, id = '01a29b7e-e82a-7000-8811-7e149e91b3fc') =>
  `---
status: ${status}
date: 2026-12-21
mnema-decision: ${id}
---

# ${title}

> Derived from the signed record: this file is a reading of decision ${id} (ADR-58), not the source of truth.

## Decision Outcome

Motivo.
`;

describe('parseMadr', () => {
  it('lê estado, data, id, título e o rótulo pelo nome do arquivo', () => {
    expect(
      parseMadr(
        'adr-58-as-decisoes-ficam-legiveis.md',
        madr('accepted', 'As decisões ficam legíveis')
      )
    ).toEqual({
      file: 'adr-58-as-decisoes-ficam-legiveis.md',
      label: 'ADR-58',
      title: 'As decisões ficam legíveis',
      status: 'accepted',
      date: '2026-12-21',
      id: '01a29b7e-e82a-7000-8811-7e149e91b3fc',
    });
  });

  it('separa a decisão substituída e quem a substituiu', () => {
    const entry = parseMadr('adr-39-abas.md', madr('superseded by ADR-49', 'Abas'));
    expect(entry.status).toBe('superseded');
    expect(entry.supersededBy).toBe('ADR-49');
  });

  it('lança com cabeçalho faltando ou estado desconhecido', () => {
    expect(() => parseMadr('adr-1-x.md', '# Sem cabeçalho\n')).toThrow('sem cabeçalho');
    expect(() => parseMadr('adr-1-x.md', madr('deprecated', 'X'))).toThrow('estado desconhecido');
    expect(() => parseMadr('sem-numero.md', madr('accepted', 'X'))).toThrow('cabeçalho incompleto');
  });
});

describe('renderDecisionsIndex', () => {
  const entry = (label: string, status: DecisionEntry['status'], extra = {}): DecisionEntry => ({
    file: `${label.toLowerCase()}-assunto.md`,
    label,
    title: `Assunto da ${label}`,
    status,
    date: '2026-12-21',
    id: 'id',
    ...extra,
  });

  const index = renderDecisionsIndex([
    entry('ADR-9', 'accepted'),
    entry('ADR-49', 'accepted'),
    entry('ADR-39', 'superseded', { supersededBy: 'ADR-49' }),
    entry('ADR-56', 'proposed', { title: 'Com | barra' }),
  ]);

  it('conta e separa por estado, a mais nova primeiro', () => {
    expect(index).toContain('2 em vigor, 1 substituídas, 1 aguardando aceite.');
    const inForce = index.slice(index.indexOf('## Em vigor'), index.indexOf('## Aguardando'));
    expect(inForce.indexOf('ADR-49')).toBeLessThan(inForce.indexOf('ADR-9]'));
    expect(index).toContain('| [ADR-39](adr-39-assunto.md) | Assunto da ADR-39 | ADR-49 |');
  });

  it('escapa a barra vertical do título dentro da tabela', () => {
    expect(index).toContain('Com \\| barra');
  });

  it('omite as seções sem decisão', () => {
    expect(renderDecisionsIndex([entry('ADR-1', 'accepted')])).not.toContain('## Substituídas');
  });

  it('dá o crédito ao mnema e diz onde ficam as notas posteriores', () => {
    expect(index).toContain('[mnema](https://mnema.work)');
    expect(index).toContain('`mnema show <id>`');
    expect(index).toContain('É opcional: para contribuir, não precisa instalar nada.');
  });
});

describe('withFileNames', () => {
  const entry = (
    label: string,
    id: string,
    file = 'adr-1-titulo-em-portugues.md'
  ): DecisionEntry => ({
    file,
    label,
    title: 'Título',
    status: 'accepted',
    date: '2026-12-21',
    id,
  });

  it('troca o nome em português do mnema por um neutro, com o número em três dígitos', () => {
    const [named] = withFileNames([entry('ADR-49', '01a29928-2dc9', 'adr-49-o-news-json.md')]);
    expect(named?.file).toBe('adr-049.md');
  });

  it('desempata rótulo repetido pelo começo do id', () => {
    const files = withFileNames([
      entry('ADR-1', '01a17a19-db53'),
      entry('ADR-1', '01a1c6af-0f6d'),
      entry('ADR-2', '01a17a19-dc31'),
    ]).map((e) => e.file);
    expect(files).toEqual(['adr-001-01a17a19.md', 'adr-001-01a1c6af.md', 'adr-002.md']);
  });

  it('lança se dois nomes coincidirem', () => {
    expect(() =>
      withFileNames([entry('ADR-1', '01a17a19-aaaa'), entry('ADR-1', '01a17a19-bbbb')])
    ).toThrow('dois arquivos com o nome adr-001-01a17a19.md');
  });
});
