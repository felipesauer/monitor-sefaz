import { describe, expect, it } from 'vitest';
import { config } from 'zod';

describe('Zod no site', () => {
  it('não tenta gerar código, que a política de conteúdo bloqueia', async () => {
    await import('../src/api/schemas.js');
    expect(config().jitless).toBe(true);
  });
});
