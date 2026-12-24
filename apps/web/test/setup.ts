import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Os schemas (com o Zod) só são importados quando uma tela precisa deles, e no teste o Vite
// os compila nessa hora: com a suíte inteira rodando numa máquina ocupada, passa de 4 s.
configure({ asyncUtilTimeout: 10_000 });
