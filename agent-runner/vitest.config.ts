import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      // Mirror tsconfig.json path aliases — both packages are consumed as raw
      // TypeScript source, never as built artifacts.
      '@devdigest/reviewer-core': path.resolve(__dirname, '../reviewer-core/src/index.ts'),
      // Tests only: the code that writes the exported files.
      '@devdigest/ci': path.resolve(__dirname, '../server/src/modules/ci'),
      '@devdigest/shared': path.resolve(__dirname, '../server/src/vendor/shared/index.ts'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
  },
});
