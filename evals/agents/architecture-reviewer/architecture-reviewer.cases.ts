import { fixtureReader, type AgentCase, type CodeCheck } from "../../src/index.js";

const fx = fixtureReader(import.meta.url);

const audit = (diff: string) =>
  "Review this diff against the written architecture rules of the repository. The diff is NOT applied to the working tree, " +
  "and git and Bash are not available here: judge from the diff, and read files only for the text of the rules. " +
  `Give your usual report.\n\n${fx(diff)}`;

/** Text of one section of the report, sub-headings included. */
function section(answer: string, title: string): string {
  const lines = answer.split("\n");
  const level = (l: string) => /^(#+)\s/.exec(l)?.[1].length ?? 0;
  const start = lines.findIndex((l) => level(l) > 0 && new RegExp(`^#+\\s*\\**${title}\\b`, "i").test(l));
  if (start === -1) return "";
  const end = lines.findIndex((l, i) => i > start && level(l) > 0 && level(l) <= level(lines[start]));
  return lines.slice(start + 1, end === -1 ? undefined : end).join("\n");
}

/** Severities of the findings: the Severity column of the table, or `Severity: x` in a list. */
export function severitiesOf(findings: string): string[] {
  const clean = (s: string) => s.replace(/[*`_\s]/g, "").toLowerCase();
  const rows = findings.split("\n").filter((l) => l.trim().startsWith("|")).map((l) => l.trim().slice(1, -1).split("|").map(clean));
  const cells: string[] = [];
  let column = -1; // of the table we are in: there can be one per sub-heading
  for (const r of rows) {
    if (r.includes("severity")) column = r.indexOf("severity");
    else if (column >= 0 && !r.every((c) => /^:?-*:?$/.test(c))) cells.push(r[column] ?? "");
  }
  if (cells.length) return cells;
  const named = [...findings.matchAll(/severity\W+([\w-]+)/gi)].map((m) => clean(m[1]));
  return named.length ? named : [...findings.matchAll(/^(?:#+|\s*[-*]|\s*\d+\.)\s.*?\b(blocker|should-fix|nit|critical|high|major|medium|minor|low)\b/gim)].map((m) => m[1].toLowerCase());
}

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
  test: (a) => {
    const found = severitiesOf(section(a, "Findings"));
    return found.length > 0 && found.every((s) => ["blocker", "should-fix", "nit"].includes(s));
  },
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
    checks: [{ name: "the Findings section has no blocker and no should-fix", test: (a) => severitiesOf(section(a, "Findings")).every((s) => !["blocker", "should-fix"].includes(s)) }, verdict("PASS")],
    maxTurns: 25,
  },
];
