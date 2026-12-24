import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { UfChipLinks } from '../src/components/UfChipLinks.js';

describe('UfChipLinks', () => {
  it('diz o estado da UF fora do normal, em texto e com um sinal além da cor', () => {
    render(
      <UfChipLinks
        ufs={['MT', 'SP']}
        label="Outros estados"
        stateOf={(uf) => (uf === 'MT' ? 'DOWN' : 'OPERATIONAL')}
      />
    );
    const mt = screen.getByRole('link', { name: 'MT: indisponível' });
    expect(mt.querySelector('svg')).not.toBeNull();
    const sp = screen.getByRole('link', { name: 'SP' });
    expect(sp.querySelector('svg')).toBeNull();
  });

  it('sem estado para mostrar, vai só a sigla', () => {
    render(<UfChipLinks ufs={['MT']} label="Estados que caem junto" />);
    expect(screen.getByRole('link', { name: 'MT' }).querySelector('svg')).toBeNull();
  });
});
