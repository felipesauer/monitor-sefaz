import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// Os schemas (com o Zod) só são importados quando uma tela precisa deles, e no teste o Vite
// os compila nessa hora: com a suíte inteira rodando, passa do 1 s padrão do `findBy`.
configure({ asyncUtilTimeout: 3000 });
