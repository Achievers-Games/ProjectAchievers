import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import sveltePlugin from 'eslint-plugin-svelte';
import svelteParser from 'svelte-eslint-parser';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default [
  {
    ignores: [
      'build/**',
      'src/lib/paraglide/**',
      '.svelte-kit/**',
      'node_modules/**',
      '.pgdata/**',
      'prisma/generated/**',
      // Builds et outils de travail locaux, hors du dépôt.
      'sites/*/dist/**',
      'sites/achievers-atelier/**',
      'sites/hades-card-review/**',
      'design/**',
      'output/**',
      '**/__pycache__/**',
      'tools/atelier/desktop/bin/**',
      'tools/atelier/desktop/obj/**',
    ],
  },
  js.configs.recommended,
  ...tsPlugin.configs['flat/recommended'],
  ...sveltePlugin.configs['flat/recommended'],
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-undef': 'off',
      // Le site est servi depuis la racine : les chemins absolus sont volontaires.
      'svelte/no-navigation-without-resolve': 'off',
    },
  },
  {
    // Les modules `.svelte.ts` utilisent les runes : le même analyseur, avec TypeScript.
    files: ['**/*.svelte', '**/*.svelte.ts'],
    languageOptions: {
      parser: svelteParser,
      parserOptions: { parser: tsParser },
    },
  },
  prettier,
  ...sveltePlugin.configs['flat/prettier'],
];
