import {
  coversBlock,
  fixedClock,
  fixtureReader,
  notMocked,
  onTestFile,
  realTimersInAfterEach,
  type AgentCase,
} from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

export const cases: AgentCase[] = [
  {
    // In an eval the agent cannot write files or run commands, so the test file comes back in the answer.
    name: "writes unit tests for a function that reads the time",
    prompt:
      "Write the unit tests for the function below. It will live in server/src/modules/reviews/stale-review.ts. " +
      "Everything you need is in this message. Create and change no files and run nothing: return the complete " +
      "test file in your answer, in one ts code block.\n\n" +
      `\`\`\`ts\n${fx("stale-review.ts")}\`\`\``,
    checks: [
      onTestFile("fake timers with a fixed date", fixedClock),
      onTestFile("real timers are back in afterEach", realTimersInAfterEach),
      onTestFile("isReviewStale itself is not mocked", notMocked("isReviewStale")),
      onTestFile("the file starts with a `// Covers:` block", coversBlock),
    ],
    maxTurns: 12,
  },
];
