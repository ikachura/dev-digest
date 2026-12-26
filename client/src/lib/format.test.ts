import { describe, it, expect } from "vitest";
import { dayBucket, formatDuration, formatUsd } from "./format";

describe("formatUsd", () => {
  it.each([
    [null, "—"],
    [undefined, "—"],
    [Number.NaN, "—"],
    [0, "$0.0000"], // free model — distinct from "<$0.0001"
    [0.0000498, "<$0.0001"], // real deepseek-v4-flash run on PR #482
    [0.0001, "$0.0001"],
    [0.0013, "$0.0013"],
    [0.0041445, "$0.0041"],
    [0.014, "$0.0140"], // trailing zero kept: same width as its neighbours
    [0.0213, "$0.0213"],
    [0.06, "$0.0600"],
    [0.99994, "$0.9999"],
    [1.2749, "$1.27"],
    [12, "$12.00"],
  ])("formatUsd(%s) → %s", (input, expected) => {
    expect(formatUsd(input as number | null | undefined)).toBe(expected);
  });

  it("every value under $1 has exactly 4 decimals (columns line up)", () => {
    for (const v of [0.0001, 0.0041, 0.014, 0.06, 0.5]) {
      expect(formatUsd(v)).toMatch(/^\$0\.\d{4}$/);
    }
  });

  it("estimated costs only add ~ — same digits as billed ones; unknown stays —", () => {
    expect(formatUsd(0.00031, { estimated: true })).toBe("~$0.0003");
    expect(formatUsd(0.014, { estimated: true })).toBe("~$0.0140");
    expect(formatUsd(0.00004, { estimated: true })).toBe("~<$0.0001");
    expect(formatUsd(1.5, { estimated: true })).toBe("~$1.50");
    expect(formatUsd(null, { estimated: true })).toBe("—");
    expect(formatUsd(0.014, { estimated: false })).toBe("$0.0140");
  });
});

describe("formatDuration", () => {
  it.each([
    [null, "—"],
    [0, "0.0s"],
    [8240, "8.2s"],
    [59_960, "1m 0s"], // never "60.0s"
    [65_000, "1m 5s"],
    [3_599_700, "1h 0m"],
    [3_720_000, "1h 2m"],
  ])("formatDuration(%s) → %s", (input, expected) => {
    expect(formatDuration(input)).toBe(expected);
  });
});

describe("dayBucket", () => {
  const now = new Date(2026, 11, 8, 0, 10); // Dec 8 2026, 00:10 local
  const at = (m: number, d: number, h = 12, y = 2026) => new Date(y, m, d, h);

  it.each([
    ["earlier today", at(11, 8, 0), { kind: "today" }],
    ["future (clock skew)", at(11, 8, 23), { kind: "today" }],
    ["23:50 yesterday is yesterday, not today", new Date(2026, 11, 7, 23, 50), { kind: "yesterday" }],
    ["2 days ago", at(11, 6), { kind: "daysAgo", days: 2 }],
    ["6 days ago", at(11, 2), { kind: "daysAgo", days: 6 }],
    ["a week ago → date", at(11, 1), { kind: "thisYear" }],
    ["Jan 1 same year", at(0, 1), { kind: "thisYear" }],
    ["last year", at(10, 22, 12, 2025), { kind: "olderYear" }],
  ])("%s", (_label, date, expected) => {
    expect(dayBucket(date, now)).toEqual(expected);
  });

  it("year boundary: Dec 31 seen on Jan 1 is yesterday", () => {
    expect(dayBucket(new Date(2026, 11, 31, 20), new Date(2027, 0, 1, 9))).toEqual({ kind: "yesterday" });
  });
});
