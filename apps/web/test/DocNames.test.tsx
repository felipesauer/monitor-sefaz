import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { DocNames, NoHyphenBreak } from '../src/components/DocNames.js';

const nowrap = (container: HTMLElement) =>
  [...container.querySelectorAll('span.whitespace-nowrap')].map((s) => s.textContent);

describe('DocNames', () => {
  it('fecha a lista com "e" e não deixa o hífen quebrar a linha', () => {
    const { container } = render(<DocNames names={['NF-e', 'CT-e', 'MDF-e']} />);
    expect(container.textContent).toBe('NF-e, CT-e e MDF-e');
    expect(nowrap(container)).toEqual(['NF-e', 'CT-e', 'MDF-e']);
  });

  it('deixa a lista aberta com last=","', () => {
    const { container } = render(<DocNames names={['NF-e', 'CT-e']} last="," />);
    expect(container.textContent).toBe('NF-e, CT-e');
  });
});

describe('NoHyphenBreak', () => {
  it('protege só as palavras com hífen e mantém o texto igual', () => {
    const text = 'Emissão off-line, com a transmissão do CT-e depois.';
    const { container } = render(<NoHyphenBreak>{text}</NoHyphenBreak>);
    expect(container.textContent).toBe(text);
    expect(nowrap(container)).toEqual(['off-line,', 'CT-e']);
  });
});
