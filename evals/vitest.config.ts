import { defineConfig } from "vitest/config";
import TrendReporter from "./src/trend-reporter.js";

export default defineConfig({
  test: {
    // *.eval.ts = model-backed evals; src/**/*.test.ts = unit tests without a model.
    include: ["**/*.eval.ts", "src/**/*.test.ts"],
    // A run limits itself (RUN_TIMEOUT_MS), and one CI case can take several runs.
    testTimeout: 0,
    // One session per test; a few files can run concurrently. Keep it modest to stay cheap.
    fileParallelism: true,
    reporters: ["default", new TrendReporter()],
  },
});
