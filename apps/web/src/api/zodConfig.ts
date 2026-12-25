import { config } from 'zod';

/**
 * Sem isto, o Zod testa se pode gerar código com `new Function`. A política de conteúdo do
 * site (`scripts/csp.js`) não deixa: ele segue sem, mas o Firefox acusa o bloqueio no console
 * a cada visita. Precisa ser o primeiro import de `schemas.ts`: vale para o que vier depois.
 */
config({ jitless: true });
