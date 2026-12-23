import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/.turbo/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    // Scripts de build em JS puro (ex.: apps/web/scripts) rodam no Node.
    files: ['**/scripts/**/*.js'],
    languageOptions: {
      globals: { console: 'readonly', process: 'readonly', URL: 'readonly' },
    },
  },
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/explicit-member-accessibility': [
        'error',
        { accessibility: 'explicit', overrides: { constructors: 'no-public' } },
      ],
    },
  },
  {
    // A entrada principal do contracts traz o Zod, que a página inicial não usa (ADR-44).
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: [
      'apps/web/src/entry-server.tsx',
      'apps/web/src/lib/openapi.ts',
      'apps/web/src/api/schemas.ts',
    ],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@monitor-sefaz/contracts',
              allowTypeImports: true,
              message:
                'Use @monitor-sefaz/contracts/lite: a entrada principal leva o Zod para a página.',
            },
          ],
        },
      ],
    },
  }
);
