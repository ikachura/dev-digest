import { describe, expect, it } from "vitest";
import { runChecks } from "./checks.js";
import * as t from "./test-file.js";

const js = (code: string) => `Here:\n\n\`\`\`ts\n${code}\n\`\`\`\nDone.`;
const llm = t.structuralLlmAnswer(["title", "summary"]);
const real = t.notMocked("isStale");
const imp = 'import { isStale } from "./stale.js";\n';

type Sample = [name: string, check: (file: string) => boolean, passes: string[], fails: string[]];
const samples: Sample[] = [
  [
    "fixedClock",
    t.fixedClock,
    [
      'vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-10T00:00:00Z"));',
      "const NOW = Date.UTC(2026, 0, 10);\nvi.useFakeTimers(); vi.setSystemTime(NOW); vi.setSystemTime(new Date(NOW + 7 * 1000));",
      'const D = new Date("2026-01-10");\nvi.useFakeTimers(); vi.setSystemTime(D.getTime() - 1);',
    ],
    [
      'vi.useFakeTimers(); vi.setSystemTime(new Date());',
      "vi.useFakeTimers(); vi.setSystemTime(new Date(Date.now()));",
      "const NOW = Date.now();\nvi.useFakeTimers(); vi.setSystemTime(NOW);",
      "vi.useFakeTimers();",
      'vi.setSystemTime(new Date("2026-01-10"));',
      '// vi.useFakeTimers(); vi.setSystemTime(0)\nconst s = "vi.useFakeTimers(); vi.setSystemTime(0)";',
    ],
  ],
  [
    "realTimersInAfterEach",
    t.realTimersInAfterEach,
    ["afterEach(() => { vi.useRealTimers(); });", "afterEach(vi.useRealTimers);"],
    ["beforeEach(() => { vi.useRealTimers(); });", "afterEach(() => { /* vi.useRealTimers() */ });", "vi.useRealTimers();"],
  ],
  [
    "notMocked",
    real,
    [`${imp}isStale(r);`, `${imp}vi.mock("./db.js"); isStale(r);`],
    [
      `${imp}vi.mock("./stale"); isStale(r);`,
      "const isStale = vi.fn(); isStale(r);",
      `${imp}vi.spyOn(mod, "isStale"); isStale(r);`,
      `${imp}// isStale(r)`,
    ],
  ],
  ["noModuleMock", t.noModuleMock, ["vi.fn();", '// vi.mock("./x")'], ['vi.mock("./x");', 'vi.doMock("./x", () => ({}));']],
  [
    "noSnapshots",
    t.noSnapshots,
    ["expect(a).toBe(1);", '"toMatchSnapshot()";'],
    ["expect(a).toMatchSnapshot();", "expect(a).toMatchInlineSnapshot(`1`);"],
  ],
  [
    "commentAboveEveryExpect",
    t.commentAboveEveryExpect,
    [
      "// an old review is stale\nexpect(isStale(a)).toBe(true);",
      "// throws on empty input\nexpect(() => f('')).toThrow();\n// returns any text\nexpect(b).toEqual({ t: expect.any(String) });",
    ],
    [
      "expect(a).toBe(1);",
      "// an old review is stale\n\nexpect(a).toBe(1);",
      "// first is fine\nexpect(a).toBe(1);\nexpect(b).toBe(2);",
      "// ok\nexpect(a).toBe(1);",
      "// ---- ====\nexpect(a).toBe(1);",
      "// nothing but a comment: expect(a)",
    ],
  ],
  [
    "structuralLlmAnswer",
    llm,
    [
      "expect(r).toMatchObject({ title: expect.any(String), files: 2 });",
      'expect(typeof r.title).toBe("string"); expect(r.files).toBe(2);',
      "expect(r.title).toEqual(expect.any(String));",
      "const shape = { title: expect.any(String) };\nexpect(r).toEqual(shape);",
      'const fake = { title: "x" };\nexpect(r.summary).toBeTypeOf("string");',
      "const TRIMMED = /^\\S(.*\\S)?$/s;\nexpect(r).toMatchObject({ title: expect.stringMatching(TRIMMED) }); expect(r.summary).toMatch(TRIMMED);",
    ],
    [
      'expect(r.title).toBe("Fix the bug");',
      'expect(r).toEqual({ title: "Fix the bug" });',
      'expect(r).toMatchObject({ title: expect.any(String), summary: "text" });',
      "expect(r).toMatchObject({ generatedAt: expect.any(Date) });",
      'const fake = { title: "x" };\nexpect(r).toMatchObject(fake);',
      "expect(r).toBeDefined();",
      "expect(r).toMatchObject({ title: expect.stringMatching(/^Fix/), summary: expect.any(String) });",
      "expect(r.title).toMatch(/Fix the bug/i);",
    ],
  ],
  [
    "coversBlock",
    t.coversBlock,
    ["// Covers:\n// - open review older than 7 days\nimport x from 'y';", "\n// Covers:\n// closed reviews\n"],
    ["import x from 'y';\n// Covers:\n// a", "// Covers: everything\n// more", "// Covers:\nimport x from 'y';", "/* Covers: */\n// a"],
  ],
];

describe.each(samples)("%s", (name, check, passes, fails) => {
  it.each(passes)("accepts %j", (code) => expect(check(code), name).toBe(true));
  it.each(fails)("refuses %j", (code) => expect(check(code), name).toBe(false));
});

describe("testFileOf", () => {
  it("takes the first block with expect(, also an unclosed one", () => {
    expect(t.testFileOf("```sh\nnpm i\n```\n" + js("expect(1)"))).toBe("expect(1)\n");
    expect(t.testFileOf("```ts\nexpect(1)\nmore")).toBe("expect(1)\nmore");
    expect(t.testFileOf("no code, only expect(1)")).toBeNull();
  });

  it("fails every check when there is no test file", () => {
    expect(runChecks([t.onTestFile("always", () => true)], "nothing here")[0].passed).toBe(false);
    expect(runChecks([t.onTestFile("always", () => true)], js("expect(1)"))[0].passed).toBe(true);
  });
});

describe("runChecks", () => {
  it("does not remember the position of a global pattern", () => {
    const check = { name: "x", test: /VERDICT: PASS/g };
    const answer = "VERDICT: PASS";
    expect([1, 2, 3].map(() => runChecks([check], answer)[0].passed)).toEqual([true, true, true]);
    expect(runChecks([{ name: "text", test: "FAIL" }], answer)[0]).toEqual({ practice: "text", passed: false, evidence: "", by: "code" });
  });
});
