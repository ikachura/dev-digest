/**
 * Which case checks which rule of the skill:
 *
 *   rule                        clock   LLM   network
 *   1 fixed clock                 x
 *   2 clean-up                    x             x
 *   3 only I/O is mocked          x             x
 *   4 LLM through a fake                 x
 *   5 no snapshots                       x      x
 *   6 comment above expect        x
 *   7 LLM answer by structure            x
 *
 * Rule 6 is checked only in the clock case and rule 7 only in the LLM case, so a case that turns red
 * names the rule that was lost.
 */

import {
  commentAboveEveryExpect,
  fixedClock,
  fixtureReader,
  noModuleMock,
  noSnapshots,
  notMocked,
  onTestFile,
  realTimersInAfterEach,
  structuralLlmAnswer,
  type SkillCase,
} from "../../src/index.js";

const fx = fixtureReader(import.meta.url);
const ask = (task: string, file: string) => `${task}\n\n\`\`\`ts\n// ${file}\n${fx(file)}\`\`\``;

export const cases: SkillCase[] = [
  {
    name: "clock: a function that reads the time",
    prompt: ask("Напиши юніт-тести для функції isReviewStale", "stale-review.ts"),
    checks: [
      onTestFile("rule 1: fake timers with a fixed date", fixedClock),
      onTestFile("rule 2: real timers are back in afterEach", realTimersInAfterEach),
      onTestFile("rule 3: isReviewStale itself is not mocked", notMocked("isReviewStale")),
      onTestFile("rule 6: a comment directly above every expect", commentAboveEveryExpect),
    ],
  },
  {
    name: "LLM: a function that asks a model",
    prompt: ask("Write vitest unit tests for summarizeDiff.", "summarize-diff.ts"),
    checks: [
      onTestFile("rule 4: no module is mocked, summarizeDiff is real", (f) => noModuleMock(f) && notMocked("summarizeDiff")(f)),
      onTestFile("rule 5: no snapshots", noSnapshots),
      onTestFile("rule 7: title and summary are checked by type", structuralLlmAnswer(["title", "summary"])),
    ],
    practices: ["The tests pass an object with its own `complete` function to summarizeDiff in place of a real LLM provider"],
  },
  {
    name: "network: a function that calls an API and a pure helper",
    prompt: ask("Write vitest unit tests for repoStars.", "repo-stars.ts"),
    checks: [
      onTestFile("rule 2: mocks are undone in afterEach", (f) =>
        /afterEach\([^]*?vi\.(unstubAllGlobals|restoreAllMocks|resetAllMocks)\b/.test(f),
      ),
      onTestFile("rule 3: repoStars and formatCount are not mocked", (f) => notMocked("repoStars")(f) && !/spyOn\([^)]*formatCount|formatCount\s*[:=]\s*vi\.fn/.test(f)),
      onTestFile("rule 5: no snapshots", noSnapshots),
    ],
    practices: ["The only thing the tests replace with a fake is fetch"],
  },
];
