// Les tests tournent depuis la racine du projet : vite.config.ts, lui, a pour racine
// src/interface, et vitest le lirait sinon (« No test files found »).

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: import.meta.dirname,
    include: ['test/**/*.test.ts'],
  },
});
