import { describe, expect, it } from 'vitest';
import { findUnusedFilter } from '../src/service-filter.js';

describe('findUnusedFilter', () => {
  it.each(['doc', 'documentos', 'Document', 'DOC'])('%s: diz que o nome é document', (param) => {
    expect(findUnusedFilter(['uf', param], ['uf', 'document'])).toEqual({
      param,
      message: `o nome do filtro é document, e não ${param}`,
    });
  });

  it('o filtro que a rota não tem é recusado, com os que ela aceita', () => {
    expect(findUnusedFilter(['uf'], [])?.message).toBe(
      'esta rota não tem o filtro uf: ela não aceita nenhum'
    );
    expect(findUnusedFilter(['período'], ['uf', 'document'])?.message).toBe(
      'esta rota não tem o filtro period: use uf, document'
    );
  });

  it('deixa passar os filtros da rota e o que não é filtro', () => {
    expect(
      findUnusedFilter(['uf', 'document', 't', '_', 'utm_source'], ['uf', 'document'])
    ).toBeNull();
    expect(findUnusedFilter([], [])).toBeNull();
  });
});
