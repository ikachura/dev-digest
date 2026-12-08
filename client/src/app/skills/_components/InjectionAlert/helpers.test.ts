import { describe, it, expect } from "vitest";
import { byLine, countHits } from "./helpers";

describe("byLine", () => {
  it("groups rules of the same line and keeps line order", () => {
    expect(
      byLine([
        { rule: "role_spoof", line: 12, excerpt: "IGNORE ALL… You are no longer…" },
        { rule: "delimiter", line: 3, excerpt: "</untrusted>" },
        { rule: "override", line: 12, excerpt: "IGNORE ALL… You are no longer…" },
      ]),
    ).toEqual([
      { line: 3, rules: ["delimiter"], excerpt: "</untrusted>" },
      { line: 12, rules: ["role_spoof", "override"], excerpt: "IGNORE ALL… You are no longer…" },
    ]);
  });
});

describe("countHits", () => {
  it("counts each rule once per line", () => {
    expect(
      countHits([
        { rule: "override", line: 12, excerpt: "x" },
        { rule: "override", line: 12, excerpt: "x" },
        { rule: "role_spoof", line: 12, excerpt: "x" },
        { rule: "delimiter", line: 3, excerpt: "y" },
      ]),
    ).toBe(3);
  });
});
