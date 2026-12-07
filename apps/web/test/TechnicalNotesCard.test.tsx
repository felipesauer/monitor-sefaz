import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import type { TechnicalNoteDTO } from '@monitor-sefaz/contracts';
import { TechnicalNotesCard } from '../src/components/TechnicalNotesCard.js';

const note = (title: string, link: string | null = null): TechnicalNoteDTO => ({
  title,
  link,
  firstSeenAt: '2026-07-10T00:00:00.000Z',
});

describe('TechnicalNotesCard', () => {
  it('não renderiza nada quando não há notas', () => {
    const { container } = render(<TechnicalNotesCard notes={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('renderiza o título e a contagem', () => {
    render(<TechnicalNotesCard notes={[note('NT 2024.001'), note('NT 2023.004')]} />);
    expect(screen.getByText('Notas Técnicas (2)')).toBeInTheDocument();
    expect(screen.getByText('NT 2024.001')).toBeInTheDocument();
  });

  it('nota com link vira âncora (target=_blank); sem link vira texto', () => {
    render(
      <TechnicalNotesCard notes={[note('Com link', 'https://x/nt'), note('Sem link', null)]} />
    );
    const anchor = screen.getByText('Com link').closest('a');
    expect(anchor).toHaveAttribute('href', 'https://x/nt');
    expect(anchor).toHaveAttribute('target', '_blank');
    // "Sem link" não é âncora
    expect(screen.getByText('Sem link').closest('a')).toBeNull();
  });

  it('colapsa: mostra só previewCount até expandir', () => {
    const notes = Array.from({ length: 8 }, (_, i) => note(`NT-${i}`));
    render(<TechnicalNotesCard notes={notes} previewCount={3} />);
    // colapsado: 3 visíveis, NT-3 ainda não
    expect(screen.getByText('NT-2')).toBeInTheDocument();
    expect(screen.queryByText('NT-5')).not.toBeInTheDocument();
    // expande
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByText('NT-5')).toBeInTheDocument();
  });

  it('não vira botão quando cabe no preview (sem controle interativo enganoso)', () => {
    render(<TechnicalNotesCard notes={[note('NT-a'), note('NT-b')]} previewCount={5} />);
    // 2 notas <= previewCount 5: header estático, sem role=button nem aria-expanded
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('NT-a')).toBeInTheDocument();
    expect(screen.getByText('NT-b')).toBeInTheDocument();
  });

  it('notas de mesmo título e sem link não colidem (keys distintas por firstSeenAt+índice)', () => {
    // Duas NTs idênticas em título e link: não deve dar warning de key nem sumir uma.
    const dup: TechnicalNoteDTO[] = [
      { title: 'NT igual', link: null, firstSeenAt: '2026-07-10T00:00:00.000Z' },
      { title: 'NT igual', link: null, firstSeenAt: '2026-07-10T00:00:00.000Z' },
    ];
    render(<TechnicalNotesCard notes={dup} />);
    expect(screen.getAllByText('NT igual')).toHaveLength(2);
  });

  it('mostra da mais recente para a mais antiga, pela data de publicação', () => {
    const notes: TechnicalNoteDTO[] = [
      { ...note('Antiga'), publishedAt: '2020-01-01' },
      { ...note('Nova'), publishedAt: '2026-12-07' },
      { ...note('Sem data'), firstSeenAt: '2024-05-10T00:00:00.000Z' },
    ];
    render(<TechnicalNotesCard notes={notes} />);
    const titles = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(titles[0]).toContain('Nova');
    expect(titles[1]).toContain('Sem data');
    expect(titles[2]).toContain('Antiga');
  });

  it('a NT nova aparece no preview mesmo depois de muitas antigas', () => {
    const old = Array.from({ length: 10 }, (_, i) => ({
      ...note(`Antiga ${i}`),
      publishedAt: `2020-01-${String(i + 1).padStart(2, '0')}`,
    }));
    render(
      <TechnicalNotesCard
        notes={[...old, { ...note('Recém-publicada'), publishedAt: '2026-12-07' }]}
      />
    );
    expect(screen.getByText('Recém-publicada')).toBeInTheDocument();
  });

  it('filtra por documento e marca a sigla na visão "Todos"', () => {
    const notes: TechnicalNoteDTO[] = [
      { ...note('NT NF-e'), document: 'NFe' },
      { ...note('NT CT-e'), document: 'CTe' },
      { ...note('NT antiga sem documento') },
    ];
    render(<TechnicalNotesCard notes={notes} />);
    expect(screen.getByRole('button', { name: /Todos/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: /NF-e \/ NFC-e/ })).toHaveTextContent('2');
    // sigla ao lado da NT, dentro da lista
    const ctItem = screen.getByText('NT CT-e').closest('li')!;
    expect(within(ctItem).getByText('CT-e')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /CT-e/ }));
    expect(screen.getByText('NT CT-e')).toBeInTheDocument();
    expect(screen.queryByText('NT NF-e')).not.toBeInTheDocument();
    expect(screen.queryByText('NT antiga sem documento')).not.toBeInTheDocument();
  });

  it('sem filtros quando só há um documento', () => {
    render(<TechnicalNotesCard notes={[note('NT-a'), note('NT-b')]} />);
    expect(screen.queryByRole('group', { name: 'Filtrar por documento' })).toBeNull();
  });

  it('mostra a data quando o título não a traz', () => {
    render(
      <TechnicalNotesCard
        notes={[
          { ...note('Nota Técnica 2025.001 v1.03'), document: 'MDFe', publishedAt: '2025-08-21' },
          {
            ...note('Nota Técnica 2026.010 - Publicada em 07/12/2026'),
            publishedAt: '2026-12-07',
          },
        ]}
      />
    );
    expect(screen.getAllByText(/Publicada em/)).toHaveLength(2);
    expect(screen.getByText('Publicada em 21/08/2025')).toBeInTheDocument();
  });
});
