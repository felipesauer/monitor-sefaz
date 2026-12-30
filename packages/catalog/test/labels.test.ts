import { describe, expect, it } from 'vitest';
import { DOC_LABEL } from '../src/labels.js';
import { DocumentType } from '../src/types.js';

describe('DOC_LABEL', () => {
  it('traz a sigla de cada documento, na ordem do DocumentType', () => {
    expect(Object.keys(DOC_LABEL)).toEqual(Object.values(DocumentType));
  });
});
