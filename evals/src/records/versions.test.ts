import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const agent = vi.hoisted(() => ({ text: "---\ntools: Read\n---\nbody" }));
vi.mock("../artifacts/load.js", () => ({ agentFile: () => agent.text, skillContent: () => "skill" }));
const { artifactVersion, casesSource, caseVersion, scoringVersion } = await import("./versions.js");

describe("versions", () => {
  it("changes with the frontmatter of an agent, and is none for the baseline", () => {
    const before = artifactVersion("agent", "x", false);
    agent.text = "---\ntools: Read, Grep\n---\nbody";
    expect(artifactVersion("agent", "x", false)).not.toBe(before);
    expect(artifactVersion("agent", "x", true)).toBe("none");
  });

  it("changes with the prompt, a check, a practice, the threshold and the scoring code", () => {
    const c = { prompt: "p", checks: [{ name: "a", test: /x/ }], practices: ["q"], threshold: 0.6 };
    const versions = [
      caseVersion(c, "", "s"),
      caseVersion({ ...c, prompt: "p2" }, "", "s"),
      caseVersion({ ...c, checks: [{ name: "a", test: /y/ }] }, "", "s"),
      caseVersion({ ...c, practices: ["r"] }, "", "s"),
      caseVersion({ ...c, threshold: 0.7 }, "", "s"),
      caseVersion(c, "", "s2"),
    ];
    expect(new Set(versions).size).toBe(versions.length);
    expect(caseVersion({ ...c, blocking: true } as typeof c, "", "s")).toBe(versions[0]);
  });

  it("sees an edited check inside the cases file, but not the blocking flag", () => {
    const dir = mkdtempSync(join(tmpdir(), "cases-"));
    const version = (text: string) => {
      writeFileSync(join(dir, "x.cases.ts"), text);
      return caseVersion({ prompt: "p" }, casesSource(join(dir, "x.eval.ts")), "s");
    };
    const before = version("{\n  test: (f) => f > 1,\n}\n");
    expect(version("{\n  test: (f) => f > 2,\n}\n")).not.toBe(before);
    expect(version("{\n  test: (f) => f > 1,\n  blocking: true,\n}\n")).toBe(before);
  });

  it("sees an edited check file, but not an edited test", () => {
    const dir = mkdtempSync(join(tmpdir(), "scoring-"));
    writeFileSync(join(dir, "checks.ts"), "1");
    const before = scoringVersion(dir);
    writeFileSync(join(dir, "checks.test.ts"), "test");
    expect(scoringVersion(dir)).toBe(before);
    writeFileSync(join(dir, "checks.ts"), "2");
    expect(scoringVersion(dir)).not.toBe(before);
  });
});
