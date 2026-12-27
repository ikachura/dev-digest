import { describe, it, expect } from "vitest";
import { diffStats, lineDiff } from "./line-diff";

describe("lineDiff", () => {
  it("marks unchanged, removed and added lines in order", () => {
    const d = lineDiff("# Title\nold rule\nkeep", "# Title\nnew rule\nkeep\nextra");
    expect(d).toEqual([
      { kind: "same", text: "# Title" },
      { kind: "del", text: "old rule" },
      { kind: "add", text: "new rule" },
      { kind: "same", text: "keep" },
      { kind: "add", text: "extra" },
    ]);
    expect(diffStats(d)).toEqual({ added: 2, removed: 1 });
  });

  it("identical texts have no changes", () => {
    const d = lineDiff("a\nb", "a\nb");
    expect(diffStats(d)).toEqual({ added: 0, removed: 0 });
    expect(d.every((l) => l.kind === "same")).toBe(true);
  });
});
