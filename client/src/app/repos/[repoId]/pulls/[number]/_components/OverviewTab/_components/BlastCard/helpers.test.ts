import { describe, it, expect } from "vitest";
import type { BlastRadius } from "@devdigest/shared";
import { blastView, callerUrl, filesOfSymbol, groupLabel, symbolsWithoutCallers } from "./helpers";

const base: BlastRadius = {
  changed_symbols: [
    { name: "rateLimit", file: "a.ts", kind: "function" },
    { name: "rateLimit", file: "b.ts", kind: "function" },
    { name: "constructor", file: "a.ts", kind: "method" },
    { name: "Options", file: "a.ts", kind: "interface" },
  ],
  downstream: [
    { symbol: "rateLimit", callers: [{ name: "x", file: "c.ts", line: 1 }], endpoints_affected: [], crons_affected: [] },
  ],
  summary: "",
  changed_files: 2,
  totals: { symbols: 4, callers: 1, endpoints: 0, crons: 0 },
  degraded: false,
};

describe("blastView", () => {
  it("checks the states in the order of the spec", () => {
    const unknown = { changed_symbols: [], downstream: [], totals: null };
    expect(blastView({ ...base, ...unknown, changed_files: 0, degraded: true })).toBe("noFiles");
    expect(blastView({ ...base, ...unknown, degraded: true, reason: "no_data" })).toBe("noIndex");
    expect(blastView({ ...base, changed_symbols: [], downstream: [] })).toBe("noSymbols");
    expect(blastView({ ...base, downstream: [] })).toBe("noCallers");
    expect(blastView({ ...base, degraded: true, reason: "index_partial" })).toBe("map");
  });
});

describe("symbol helpers", () => {
  it("labels callables with parentheses and is safe for prototype names", () => {
    expect(groupLabel(base.changed_symbols, "rateLimit")).toBe("rateLimit()");
    expect(groupLabel(base.changed_symbols, "constructor")).toBe("constructor()");
    expect(groupLabel(base.changed_symbols, "Options")).toBe("Options");
    expect(groupLabel(base.changed_symbols, "toString")).toBe("toString");
  });

  it("merges the files of one name and lists the symbols nobody calls", () => {
    expect(filesOfSymbol(base.changed_symbols, "rateLimit")).toEqual(["a.ts", "b.ts"]);
    expect(symbolsWithoutCallers(base).map((c) => c.name)).toEqual(["constructor", "Options"]);
  });

  it("links a caller only when the repo and the indexed commit are known", () => {
    const caller = { name: "x", file: "app/[id]/c.ts", line: 7 };
    expect(callerUrl(caller, "o/r", "sha1")).toBe("https://github.com/o/r/blob/sha1/app/%5Bid%5D/c.ts#L7");
    expect(callerUrl(caller, null, "sha1")).toBeUndefined();
    expect(callerUrl(caller, "o/r", null)).toBeUndefined();
  });
});
