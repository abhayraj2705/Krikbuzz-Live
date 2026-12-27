import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/coverage/**'] },
  { files: ['apps/web/**/*.tsx'], ...reactHooks.configs.flat.recommended },
  js.configs.recommended,
  // Run by mongosh, which provides these globals.
  { files: ['infra/mongo-users.js'], languageOptions: { globals: { db: 'readonly', process: 'readonly' } } },
  // Small Node scripts, run by hand.
  { files: ['apps/*/scripts/*.mjs'], languageOptions: { globals: { console: 'readonly', process: 'readonly' } } },
  // The service worker is plain JavaScript run by the browser, with a worker's globals.
  {
    files: ['apps/web/public/sw.js'],
    languageOptions: {
      globals: Object.fromEntries(['self', 'caches', 'fetch', 'URL', 'Response', 'console'].map((name) => [name, 'readonly'])),
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
  },
  {
    // Matchers such as expect.any() are typed as any, so these rules only add noise in tests.
    files: ['**/*.test.{ts,tsx}', 'tests/**/*.ts'],
    rules: {
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
);
