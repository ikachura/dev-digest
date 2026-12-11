import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffGroup } from "@devdigest/shared";
import {
  diffStat,
  filesWithFindingsSet,
  findingFileCount,
  hasReviewRun,
  joinGroupFiles,
  prFileFindings,
} from "./helpers";

function finding(id: string, file: string, extra: Partial<FindingRecord> = {}): FindingRecord {
  return {
    id,
    severity: "WARNING",
    category: "bug",
    title: id,
    file,
    start_line: 1,
    end_line: 1,
    rationale: "r",
    suggestion: null,
    confidence: 0.9,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...extra,
  };
}

function review(id: string, agentId: string | null, createdAt: string, findings: FindingRecord[]): ReviewRecord {
  return {
    id,
    agent_id: agentId,
    kind: "review",
    created_at: createdAt,
    findings,
  } as unknown as ReviewRecord;
}

const FILES: PrFile[] = [
  { path: "src/a.ts", additions: 3, deletions: 1, patch: "@@ -1 +1 @@\n-a\n+b" },
  { path: "README.md", additions: 2, deletions: 0, patch: "@@ -0,0 +1,2 @@\n+x\n+y" },
  { path: "src/b.ts", additions: 5, deletions: 2, patch: null },
];

const CORE: SmartDiffGroup = {
  role: "core",
  files: [
    { path: "src/b.ts", additions: 5, deletions: 2, finding_lines: [] },
    { path: "src/a.ts", additions: 3, deletions: 1, finding_lines: [4, 9] },
    { path: "src/gone.ts", additions: 1, deletions: 0, finding_lines: [2] },
  ],
};

describe("DiffTab helpers", () => {
  it("joins a group's files in group order and attaches patches by path", () => {
    expect(joinGroupFiles(CORE, FILES)).toEqual([
      { path: "src/b.ts", additions: 5, deletions: 2, patch: null },
      { path: "src/a.ts", additions: 3, deletions: 1, patch: "@@ -1 +1 @@\n-a\n+b" },
      { path: "src/gone.ts", additions: 1, deletions: 0, patch: null }, // not in pr.files → no patch
    ]);
    expect(findingFileCount(CORE)).toBe(2);
    expect(findingFileCount({ role: "docs", files: [] })).toBe(0);
  });

  it("takes file dots from the smart diff when loaded, from the findings otherwise", () => {
    const smart: SmartDiff = {
      groups: [CORE, { role: "docs", files: [{ path: "README.md", additions: 2, deletions: 0, finding_lines: [] }] }],
      split_suggestion: { too_big: false, total_lines: 11, proposed_splits: [] },
    };
    const findings = [finding("f1", "README.md")];
    expect([...filesWithFindingsSet(smart, findings)].sort()).toEqual(["src/a.ts", "src/gone.ts"]);
    expect([...filesWithFindingsSet(undefined, findings)]).toEqual(["README.md"]);
  });

  it("keeps only active findings of the latest review per agent on the PR's files", () => {
    const reviews = [
      review("old", "agent-1", "2026-12-01T10:00:00Z", [finding("stale", "src/a.ts")]),
      review("new", "agent-1", "2026-12-02T10:00:00Z", [
        finding("keep", "src/a.ts"),
        finding("dismissed", "src/a.ts", { dismissed_at: "2026-12-03T10:00:00Z" }),
        finding("accepted", "src/b.ts", { accepted_at: "2026-12-03T10:00:00Z" }),
        finding("off-pr", "src/other.ts"),
      ]),
      review("seed", null, "2026-11-30T10:00:00Z", [finding("seed", "README.md")]),
    ];
    expect(prFileFindings(reviews, FILES).map((f) => f.id).sort()).toEqual(["accepted", "keep", "seed"]);
    expect(prFileFindings(undefined, FILES)).toEqual([]);
  });

  it("knows whether a review has run and sums the diff stat", () => {
    expect(hasReviewRun(undefined)).toBe(false);
    expect(hasReviewRun([])).toBe(false);
    expect(hasReviewRun([{ ...review("x", null, "2026-12-01T00:00:00Z", []), kind: "summary" as const }])).toBe(false);
    expect(hasReviewRun([review("x", null, "2026-12-01T00:00:00Z", [])])).toBe(true);
    expect(diffStat(FILES)).toEqual({ additions: 10, deletions: 3 });
  });

});
