import { expect, it } from "vitest";
import { fromRows, fromText, parseExpected, parseLine } from "./helpers";

const ROW = { type: "must_find", file: "a.ts", start_line: 1, end_line: 2 } as const;

it("names what is wrong in the JSON", () => {
  expect(parseExpected("[]")).toEqual({ ok: true, list: [] });
  expect(parseExpected("[{")).toEqual({ ok: false, reason: "syntax" });
  expect(parseExpected("{}")).toEqual({ ok: false, reason: "not_a_list" });
  const at = (row: object) => parseExpected(JSON.stringify([ROW, row]));
  expect(at({ ...ROW, start_line: null })).toEqual({ ok: false, reason: "value", at: "[1].start_line" });
  expect(at({ ...ROW, type: "maybe" })).toEqual({ ok: false, reason: "value", at: "[1].type" });
  expect(at({ ...ROW, line: 3 })).toEqual({ ok: false, reason: "value", at: "[1].line" });
});

it("a valid text replaces the rows, an invalid one keeps the last valid ones", () => {
  const start = fromRows([ROW]);
  const broken = fromText(start, "[");
  expect(broken).toEqual({ rows: [ROW], text: "[" });
  expect(fromText(broken, "[]")).toEqual({ rows: [], text: "[]" });
  // Empty lines are a draft: it has rows, but cannot be saved.
  const draft = JSON.stringify([{ ...ROW, start_line: null }]);
  expect(fromText(start, draft).rows).toEqual([{ ...ROW, start_line: null }]);
  expect(parseExpected(draft).ok).toBe(false);
});

it("a line field takes digits only; empty is not line 0", () => {
  expect(parseLine("12a")).toBe(12);
  expect(parseLine("0")).toBe(0);
  expect(parseLine("")).toBeNull();
});
