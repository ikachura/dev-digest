import { defineConfig } from 'vitest/config';
import path from 'node:path';

/** `pnpm verify:l06`: the eval pipeline without Docker, a network or a model (SPEC-11 AC-70). */
export default defineConfig({
  resolve: {
    alias: {
      '@devdigest/shared': path.resolve(__dirname, 'src/vendor/shared'),
      '@devdigest/reviewer-core': path.resolve(__dirname, '../reviewer-core/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/eval-*.test.ts'],
    exclude: ['**/*.it.test.ts', '**/node_modules/**'],
    setupFiles: ['./test/helpers/no-network.ts'],
    // Lets eval-files.test.ts check that the guard above is on.
    env: { NO_NETWORK_GUARD: 'on' },
  },
});
