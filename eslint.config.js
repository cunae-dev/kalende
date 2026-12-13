import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores([
    '**/dist/', '**/build/', '**/.svelte-kit/', '**/coverage/', '**/.docusaurus/',
    // App mobile : projets natifs générés (expo prebuild) et configuration Metro en CommonJS.
    'mobile/android/', 'mobile/ios/', 'mobile/.expo/', 'mobile/metro.config.js',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  svelte.configs.recommended,
  {
    files: ['**/*.svelte'],
    languageOptions: {
      parserOptions: { parser: tseslint.parser },
    },
    // Svelte Check vérifie les noms et les types dans les composants TypeScript.
    rules: { 'no-undef': 'off' },
  },
  {
    // Smoke CI : script Node qui évalue aussi du code dans la page (Playwright).
    files: ['ci/browser/**/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
        fetch: 'readonly',
        setTimeout: 'readonly',
        document: 'readonly',
        sessionStorage: 'readonly',
      },
    },
  },
  {
    // Scripts CI Node (hors Playwright).
    files: ['ci/*.mjs'],
    languageOptions: {
      globals: {
        process: 'readonly',
        console: 'readonly',
      },
    },
  },
  {
    // App mobile React Native (#116) : règles React Hooks uniquement.
    files: ['mobile/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
);
