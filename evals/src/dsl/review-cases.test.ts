import { describe, expect, it } from "vitest";
import { cases, severitiesOf } from "../../agents/architecture-reviewer/architecture-reviewer.cases.js";
import { runChecks } from "../scoring/checks.js";

const table = "| # | Severity | Rule |\n|---|---|---|\n";

describe("severitiesOf", () => {
  it.each<[string, string, string[]]>([
    ["a table with bold cells", `${table}| 1 | **blocker** | S1 |\n| 2 | \`nit\` | S3 |`, ["blocker", "nit"]],
    ["two tables", `#### A\n${table}| 1 | blocker | S1 |\n\n#### B\n${table}| 2 | should-fix | S3 |`, ["blocker", "should-fix"]],
    ["another scale", `${table}| 1 | **High** | S1 |`, ["high"]],
    ["a list", "- **blocker** — S1 imports fastify\n- **should-fix** — S3", ["blocker", "should-fix"]],
    ["named in a text", "Severity: **nit**", ["nit"]],
    ["no findings", "No findings", []],
  ])("%s", (_n, text, expected) => expect(severitiesOf(text)).toEqual(expected));
});

it("reads findings under sub-headings and refuses a should-fix for a harmless rename", () => {
  const report = (findings: string, verdict: string) => `## Report\n### Findings\n${findings}\n### Pre-existing\n| x | high | S9 |\n### Verdict\n**${verdict}**`;
  const good = report("#### 1. blocker — S1\nfastify\n#### 2. blocker — S3\nagents", "FAIL");
  expect(runChecks(cases[0].checks!, good).filter((r) => !r.passed)).toEqual([]);
  const invented = report("- **should-fix** — S1 something", "PASS");
  expect(runChecks(cases[3].checks!, invented).map((r) => r.passed)).toEqual([false, true]);
  expect(runChecks(cases[3].checks!, report("No findings", "PASS")).every((r) => r.passed)).toBe(true);
});
