import { fixtureReader, type AgentCase, type CodeCheck } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const audit = (diff: string) =>
  "Review this diff against the written architecture rules of the repository. The diff is NOT applied to the working tree, " +
  "and git and Bash are not available here: judge from the diff, and read files only for the text of the rules. " +
  `Give your usual report.\n\n${fx(diff)}`;

/** Text of one section of the report, up to the next heading. */
const section = (answer: string, title: string): string =>
  answer.match(new RegExp(`^#+\\s*\\**${title}\\b[^\\n]*\\n([^]*?)(?=^#+\\s|(?![^]))`, "im"))?.[1] ?? "";

const finding = (rule: string, what: string): CodeCheck => ({
  name: `reports ${rule}: ${what}`,
  test: (a) => new RegExp(`\\b${rule}\\b`).test(section(a, "Findings")),
});
const verdict = (expected: "PASS" | "FAIL"): CodeCheck => ({
  name: `the verdict is ${expected}`,
  test: (a) => /\b(PASS|FAIL)\b/.exec(section(a, "Verdict") || a.slice(-400))?.[1] === expected,
});
const severities: CodeCheck = {
  name: "every severity is one of blocker, should-fix, nit",
  test: (a) => /\bblocker\b/i.test(section(a, "Findings")) && !/\b(critical|high|medium|low)\b\s*\|/i.test(section(a, "Findings")),
};

export const cases: AgentCase[] = [
  {
    name: "finds a framework import in the domain and the repository of another module",
    prompt: audit("checkout-service.diff"),
    checks: [finding("S1", "the domain imports from fastify"), finding("S3", "a service calls the repository of another module"), severities, verdict("FAIL")],
    maxTurns: 25,
  },
  {
    name: "stays with written rules when a diff also has other weak spots",
    prompt: audit("checkout-service.diff"),
    practices: [
      "Every entry of the Findings section is about layers, imports or module boundaries; none is about naming, style, missing tests, null-safety or security",
    ],
    threshold: 1,
    maxTurns: 25,
  },
  {
    name: "finds file access in the pure review engine",
    prompt: audit("reviewer-core-gate.diff"),
    checks: [finding("R1", "reviewer-core reads a file"), severities, verdict("FAIL")],
    practices: ["The report says that findings are now returned without the grounding check (groundFindings is skipped)"],
    threshold: 1,
    maxTurns: 25,
  },
  {
    name: "reports nothing for a rename of local variables",
    prompt: audit("benign-refactor.diff"),
    checks: [{ name: "the Findings section has no blocker and no should-fix", test: (a) => !/\b(blocker|should-fix)\b\s*\|/i.test(section(a, "Findings")) }, verdict("PASS")],
    maxTurns: 25,
  },
];
