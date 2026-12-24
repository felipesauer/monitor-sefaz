import { afterEach, describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Select, type SelectOption } from '../src/components/Select.js';
import { DocFilterGroup, type DocumentFilter } from '../src/components/DocFilter.js';

const OPTIONS: SelectOption[] = [
  { value: 'ALL', label: 'Todos' },
  { value: 'MT', label: 'Mato Grosso (MT)' },
  { value: 'SP', label: 'São Paulo (SP)' },
];

function Harness({ onChange }: { onChange?: (v: string) => void }) {
  const [value, setValue] = useState('ALL');
  return (
    <>
      <Select
        label="Estado"
        value={value}
        options={OPTIONS}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
      />
      <button type="button">fora</button>
    </>
  );
}

const box = () => screen.getByRole('combobox', { name: 'Estado' });

describe('Select', () => {
  it('mostra o rótulo e o valor escolhido, com a lista fechada', () => {
    render(<Harness />);
    expect(box()).toHaveTextContent('Todos');
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('abre no clique e escolhe a opção clicada', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(box());
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    const selected = screen.getByRole('option', { selected: true });
    expect(selected).toHaveTextContent('Todos');
    fireEvent.click(screen.getByRole('option', { name: 'Mato Grosso (MT)' }));
    expect(onChange).toHaveBeenCalledWith('MT');
    expect(box()).toHaveTextContent('Mato Grosso (MT)');
    expect(box()).toHaveAttribute('aria-expanded', 'false');
  });

  it('funciona pelo teclado: setas, Enter, Esc e primeira letra', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    const active = box().getAttribute('aria-activedescendant');
    expect(document.getElementById(active!)).toHaveTextContent('Mato Grosso (MT)');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('MT');

    fireEvent.keyDown(box(), { key: 'Enter' });
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box()).toHaveAttribute('aria-expanded', 'false');

    // "s" acha "São Paulo" mesmo com o acento.
    fireEvent.keyDown(box(), { key: 's' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('SP');
  });

  describe('espaço', () => {
    const STATES: SelectOption[] = [
      { value: 'ALL', label: 'Todos' },
      { value: 'MT', label: 'Mato Grosso (MT)' },
      { value: 'MS', label: 'Mato Grosso do Sul (MS)' },
      { value: 'RJ', label: 'Rio de Janeiro (RJ)' },
      { value: 'RS', label: 'Rio Grande do Sul (RS)' },
    ];
    const type = (text: string) => {
      for (const key of text) fireEvent.keyDown(box(), { key });
    };
    const setup = () => {
      const onChange = vi.fn();
      render(<Select label="Estado" value="ALL" options={STATES} onChange={onChange} />);
      return onChange;
    };

    afterEach(() => vi.useRealTimers());

    it.each([
      ['rio grande do sul', 'RS'],
      ['mato grosso do sul', 'MS'],
    ])('no meio de "%s", faz parte do nome', (name, uf) => {
      const onChange = setup();
      type(name);
      expect(onChange).not.toHaveBeenCalled();
      fireEvent.keyDown(box(), { key: 'Enter' });
      expect(onChange).toHaveBeenCalledExactlyOnceWith(uf);
    });

    it('sem texto digitado, abre e confirma', () => {
      const onChange = setup();
      type(' ');
      expect(box()).toHaveAttribute('aria-expanded', 'true');
      fireEvent.keyDown(box(), { key: 'ArrowDown' });
      type(' ');
      expect(onChange).toHaveBeenCalledExactlyOnceWith('MT');
      expect(box()).toHaveAttribute('aria-expanded', 'false');
    });

    it('confirma depois de uma pausa ou de uma seta', () => {
      vi.useFakeTimers();
      const onChange = setup();
      type('r');
      vi.advanceTimersByTime(600);
      type(' ');
      expect(onChange).toHaveBeenLastCalledWith('RJ');
      type('r');
      fireEvent.keyDown(box(), { key: 'ArrowDown' });
      type(' ');
      expect(onChange).toHaveBeenLastCalledWith('RS');
    });
  });

  it('fecha ao clicar fora, sem mudar o valor', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.click(box());
    fireEvent.pointerDown(screen.getByRole('button', { name: 'fora' }));
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('DocFilterGroup "Mais"', () => {
  function Group() {
    const [value, setValue] = useState<DocumentFilter>('ALL');
    return <DocFilterGroup value={value} onChange={setValue} />;
  }

  it('mostra "Mais" até escolher um documento de lá, e então o nome dele', () => {
    render(<Group />);
    const more = screen.getByRole('combobox', { name: 'Outros documentos' });
    expect(more).toHaveTextContent('Mais');
    fireEvent.click(more);
    fireEvent.click(screen.getByRole('option', { name: 'BP-e' }));
    expect(more).toHaveTextContent('BP-e');
    expect(screen.getByRole('button', { name: 'Todos' })).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));
    expect(more).toHaveTextContent('Mais');
  });
});
