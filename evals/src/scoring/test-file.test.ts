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
      'import { DAYS } from "./s";\nconst NOW = new Date("2026-01-10");\nvi.useFakeTimers(); vi.setSystemTime(new Date(NOW.getTime() + DAYS * 86400000));',
      'let now: Date;\nbeforeEach(() => { now = new Date("2026-01-15"); vi.useFakeTimers(); vi.setSystemTime(now); });',
      'const r = { createdAt: new Date("2026-01-01") };\nvi.useFakeTimers(); vi.setSystemTime(r.createdAt.getTime() + 5);',
      "vi.useFakeTimers(); const at = (iso: string) => vi.setSystemTime(new Date(iso)); at('2026-01-01');",
      'vi.useFakeTimers().setSystemTime(new Date("2026-01-01"));',
      'beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-01")); });\nit("x", () => { vi.setSystemTime(Date.now() + 1000); });',
    ],
    [
      'vi.useFakeTimers(); vi.setSystemTime(new Date());',
      "vi.useFakeTimers(); vi.setSystemTime(new Date(Date.now()));",
      "const NOW = Date.now();\nvi.useFakeTimers(); vi.setSystemTime(NOW);",
      'let now: Date;\nbeforeEach(() => { now = new Date(); vi.useFakeTimers(); vi.setSystemTime(now); });',
      'it("a", () => { const now = new Date("2026-01-01"); vi.useFakeTimers(); vi.setSystemTime(now); });\nit("b", () => { const now = new Date(); vi.setSystemTime(now); });',
      "function now() { return new Date(); }\nvi.useFakeTimers(); vi.setSystemTime(now());",
      'describe("a", () => { beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-01")); }); });\ndescribe("b", () => { beforeEach(() => { vi.setSystemTime(new Date()); }); });',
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
    "fetchIsRestored",
    t.fetchIsRestored,
    [
      'vi.stubGlobal("fetch", vi.fn()); afterEach(() => { vi.unstubAllGlobals(); });',
      'vi.spyOn(globalThis, "fetch"); afterEach(() => { vi.restoreAllMocks(); });',
      'const spy = vi.spyOn(global, "fetch"); afterEach(() => spy.mockRestore());',
      "const original = globalThis.fetch; (globalThis as any).fetch = vi.fn(); afterEach(() => { (globalThis as any).fetch = original; });",
      "const original = globalThis.fetch; globalThis.fetch = vi.fn(); afterEach(() => { globalThis.fetch = original; });",
    ],
    [
      'vi.stubGlobal("fetch", vi.fn()); afterEach(() => { vi.restoreAllMocks(); });',
      "global.fetch = vi.fn(); afterEach(() => { vi.resetAllMocks(); });",
      "global.fetch = vi.fn(); afterEach(() => { global.fetch = vi.fn(); });",
      '(globalThis as any).fetch = vi.fn(); vi.stubGlobal("fetch", vi.fn()); afterEach(() => { vi.unstubAllGlobals(); });',
      'vi.spyOn(globalThis, "fetch"); afterEach(() => { vi.clearAllMocks(); }); beforeEach(() => { vi.restoreAllMocks(); });',
      'vi.stubGlobal("fetch", vi.fn());',
      "afterEach(() => { vi.unstubAllGlobals(); });",
    ],
  ],
  [
    "notMocked",
    real,
    [
      `${imp}isStale(r);`,
      `${imp}vi.mock("./db.js"); isStale(r);`,
      `${imp}import * as db from "./db";\nvi.mock("./db"); db.load(); isStale(r);`,
      'import * as m from "./stale";\nm.isStale(r);',
      'const { isStale } = await import("./stale"); isStale(r);',
    ],
    [
      'vi.mock("./stale"); const { isStale } = await import("./stale"); isStale(r);',
      `${imp}vi.mock("../reviews/stale"); isStale(r);`,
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
      "// a review of exactly seven days is\n// stale\nexpect(a).toBe(1);",
      "// throws on empty input\nexpect(() => f('')).toThrow();\n// returns any text\nexpect(b).toEqual({ t: expect.any(String) });",
    ],
    [
      "expect(a).toBe(1);",
      "// an old review is stale\n\nexpect(a).toBe(1);",
      "// first is fine\nexpect(a).toBe(1);\nexpect(b).toBe(2);",
      "// ok\nexpect(a).toBe(1);",
      "// ---- ====\nexpect(a).toBe(1);",
      "// nothing but a comment: expect(a)",
      "// eslint-disable-next-line some-rule here\nexpect(a).toBe(1);",
      "// the first is fine\nexpect(a).toBe(1);\nexpect.soft(b).toBe(2);",
    ],
  ],
  [
    "structuralLlmAnswer",
    llm,
    [
      "expect(r).toMatchObject({ title: expect.any(String), files: 2 });",
      'expect(typeof r.title).toBe("string"); expect(r.files).toBe(2);',
      "expect(r.title).toEqual(expect.any(String));",
      "expect(r).toEqual(expect.objectContaining({ title: expect.any(String) }));",
      "const { title } = await f(); expect(typeof title).toBe('string');",
      "const { title: t } = await f(); expect(t).toEqual(expect.any(String));",
      "expect(r).toHaveProperty('title', expect.any(String));",
      "expect(typeof r.title === 'string').toBe(true);",
      "expect(typeof r.title).toBe('string'); expect(r.title).not.toBe(''); expect(r.title).toBe(r.title.trim());",
      "const reply = { title: 'Fix bug' }; const { title } = reply; expect(title).toBe('Fix bug'); expect(typeof r.title).toBe('string');",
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
      ...[
        "const { title } = await f(); expect(title).toBe('Fix bug');",
        "expect(r).toHaveProperty('title', 'Fix bug');",
        "expect(r).toEqual(expect.objectContaining({ title: 'Fix bug' }));",
        "expect(r.title.trim()).toBe('Fix bug');",
        "expect(r.title).toBe(fake.title);",
        "const { title } = await f(); expect(title).toBe(expected.title);",
        "const { title } = await f(); expect(title).toBe('New title');",
      ].map((bad) => `expect(typeof r.summary).toBe('string');\n${bad}`),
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
    expect(t.testFileOf(js("{ title: expect.any(String) }") + "\n" + js("expect(2)"))).toBe("expect(2)\n");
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
