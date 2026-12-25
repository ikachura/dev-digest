import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { findingAnchorKey, findingLineRange, partitionFindings, topSeverity } from "./findings";
import { keysForLine } from "./comments";
import { parsePatch } from "./helpers";

function finding(over: Partial<FindingRecord>): FindingRecord {
  return {
    id: "f",
    severity: "WARNING",
    category: "bug",
    title: "t",
    file: "src/a.ts",
    start_line: 1,
    end_line: 1,
    rationale: "r",
    suggestion: null,
    confidence: 0.8,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...over,
  };
}

function renderedKeysOf(patch: string | null): Set<string> {
  const keys = new Set<string>();
  for (const ln of parsePatch(patch)) for (const k of keysForLine(ln)) keys.add(k);
  return keys;
}

// new side: 10 ctx, 11 add, 12 ctx; old side: 10 ctx, 11 del (only LEFT:11), 12 ctx
const PATCH = "@@ -10,3 +10,3 @@\n ctx\n-old\n+new\n ctx2";

describe("diff-viewer findings helpers", () => {
  it("anchors a finding on the new-side start line", () => {
    expect(findingAnchorKey({ start_line: 42 })).toBe("RIGHT:42");
  });

  it("partitions findings into rendered lines vs. not-in-patch", () => {
    const onAdd = finding({ id: "add", start_line: 11 });
    const onAdd2 = finding({ id: "add2", start_line: 11, severity: "CRITICAL" });
    const onCtx = finding({ id: "ctx", start_line: 10 });
    const outside = finding({ id: "outside", start_line: 88 });
    const { matched, unanchored } = partitionFindings(
      [onAdd, onCtx, outside, onAdd2],
      renderedKeysOf(PATCH),
    );
    expect(matched.get("RIGHT:11")?.map((f) => f.id)).toEqual(["add", "add2"]);
    expect(matched.get("RIGHT:10")?.map((f) => f.id)).toEqual(["ctx"]);
    expect(unanchored.map((f) => f.id)).toEqual(["outside"]);
  });

  it("treats a line that exists only on the old side as unanchored", () => {
    // Old/new numbering differs: old line 13 does not exist as RIGHT:13.
    const patch = "@@ -12,2 +12,1 @@\n ctx\n-removed";
    const keys = renderedKeysOf(patch);
    expect(keys.has("LEFT:13")).toBe(true);
    const { matched, unanchored } = partitionFindings([finding({ start_line: 13 })], keys);
    expect(matched.size).toBe(0);
    expect(unanchored).toHaveLength(1);
  });

  it("AC-22: the no-newline marker stays visible but takes no line number", () => {
    const marker = "\\ No newline at end of file";
    const lines = parsePatch(`@@ -9,2 +9,3 @@\n ctx\n-old\n${marker}\n+new\n+last\n${marker}`);
    expect(lines.slice(1)).toEqual([
      { kind: "ctx", text: "ctx", oldNo: 9, newNo: 9 },
      { kind: "del", text: "old", oldNo: 10 },
      { kind: "ctx", text: marker },
      { kind: "add", text: "new", newNo: 10 },
      { kind: "add", text: "last", newNo: 11 },
      { kind: "ctx", text: marker },
    ]);
    expect(keysForLine(lines[3]!)).toEqual([]); // no comment or finding can land on it
  });

  it("puts every finding in the unanchored bucket when the patch is null", () => {
    const fs = [finding({ id: "a", start_line: 1 }), finding({ id: "b", start_line: 2 })];
    const { matched, unanchored } = partitionFindings(fs, renderedKeysOf(null));
    expect(matched.size).toBe(0);
    expect(unanchored.map((f) => f.id)).toEqual(["a", "b"]);
  });

  it("picks the highest severity on a line", () => {
    expect(topSeverity([])).toBeNull();
    expect(topSeverity([{ severity: "SUGGESTION" }, { severity: "WARNING" }])).toBe("WARNING");
    expect(
      topSeverity([{ severity: "WARNING" }, { severity: "CRITICAL" }, { severity: "SUGGESTION" }]),
    ).toBe("CRITICAL");
  });

  it("reports a line range with a null end for single-line findings", () => {
    expect(findingLineRange({ start_line: 12, end_line: 12 })).toEqual({ start: 12, end: null });
    expect(findingLineRange({ start_line: 45, end_line: 52 })).toEqual({ start: 45, end: 52 });
  });
});
