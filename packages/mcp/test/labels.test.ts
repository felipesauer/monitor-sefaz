import { DOC_LABEL as CATALOG_DOC_LABEL } from '@monitor-sefaz/catalog';
import { describe, expect, it } from 'vitest';
import { DOC_LABEL } from '../src/labels.js';

describe('DOC_LABEL', () => {
  it('a cópia é igual à tabela do catálogo, na mesma ordem', () => {
    expect(Object.entries(DOC_LABEL)).toEqual(Object.entries(CATALOG_DOC_LABEL));
  });
});
