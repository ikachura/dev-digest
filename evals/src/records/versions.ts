/**
 * Versions of what was measured. Two series can be compared only if their cases are the same, and a
 * series is valid only if its artifact did not change while it ran.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { IS_BASELINE } from "../config.js";
import { agentFile, skillContent } from "../artifacts/load.js";
import { AGENTS_DIR, EVALS_DIR, REPO_ROOT, SKILLS_DIR } from "../artifacts/paths.js";
import type { CodeCheck } from "../scoring/checks.js";

export const hash = (...parts: string[]): string => {
  const h = createHash("sha256");
  for (const p of parts) h.update(`${p.length}:${p}`);
  return h.digest("hex").slice(0, 12);
};

const files = (paths: string[]): string[] => paths.flatMap((p) => [p, existsSync(p) ? readFileSync(p, "utf8") : ""]);

/** Exactly the text the model gets; for an agent the whole file, because its frontmatter decides the tools. */
export function artifactVersion(tier: "skill" | "agent", name: string, baseline = IS_BASELINE): string {
  if (baseline) return "none";
  return hash(tier === "skill" ? skillContent(name) : agentFile(name));
}

/** The harness a workflow session sees, plus the files its cases expect to be read. */
export function workflowVersion(expectedFiles: string[] = []): string {
  const list = (dir: string, keep: (f: string) => boolean) => readdirSync(dir).filter(keep).sort();
  return hash(
    ...files([
      ...["AGENTS.md", "CLAUDE.md", ".claude/settings.json", ...expectedFiles].map((f) => join(REPO_ROOT, f)),
      ...list(AGENTS_DIR, (f) => f.endsWith(".md")).map((f) => join(AGENTS_DIR, f)),
      ...list(SKILLS_DIR, (d) => existsSync(join(SKILLS_DIR, d, "SKILL.md"))).map((d) => join(SKILLS_DIR, d, "SKILL.md")),
    ]),
  );
}

/** Content of the scoring code: another check is another case. */
export function scoringVersion(dir = join(EVALS_DIR, "src", "scoring")): string {
  return hash(...files(readdirSync(dir).filter((f) => !f.endsWith(".test.ts")).sort().map((f) => join(dir, f))));
}

export interface CaseInput {
  prompt: string;
  checks?: CodeCheck[];
  practices?: string[];
  threshold?: number;
  maxTurns?: number;
  /** Everything else that decides the result (workflow expectations). */
  expect?: unknown;
}

export const caseVersion = (c: CaseInput, scoring = scoringVersion()): string =>
  hash(
    c.prompt,
    JSON.stringify((c.checks ?? []).map((k) => [k.name, String(k.test)])),
    JSON.stringify([c.practices ?? [], c.threshold ?? null, c.maxTurns ?? null, c.expect ?? null]),
    scoring,
  );
