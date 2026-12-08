import type { ConventionCandidate } from "@devdigest/shared";

/** Headings / labels of the generated body (from next-intl, so the helper stays pure). */
export interface SkillBodyLabels {
  title: string;
  intro: string;
  rules: string;
  evidence: string;
}

const FENCE_LANG: Record<string, string> = {
  ts: "ts", tsx: "tsx", js: "js", jsx: "jsx", mjs: "js", cjs: "js", json: "json",
  py: "python", go: "go", rb: "ruby", java: "java", kt: "kotlin", rs: "rust",
  css: "css", scss: "scss", html: "html", md: "md", yml: "yaml", yaml: "yaml", sql: "sql", sh: "bash",
};

/** Code-fence language for a path ("" when unknown). */
export function fenceLang(path: string): string {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return FENCE_LANG[ext] ?? "";
}

/** `path:12-18` / `path:12` / `path`. */
function where(c: ConventionCandidate): string {
  const a = c.evidence_start_line;
  const b = c.evidence_end_line;
  if (a == null) return c.evidence_path;
  return b != null && b !== a ? `${c.evidence_path}:${a}-${b}` : `${c.evidence_path}:${a}`;
}

/**
 * The skill body: a title, an intro and one numbered rule per selected
 * convention with its evidence (location + snippet). Only the given
 * conventions go in — the caller passes the accepted, checked ones.
 */
export function buildSkillBody(conventions: ConventionCandidate[], labels: SkillBodyLabels): string {
  const rules = conventions.map((c, i) => {
    const fence = "```";
    return [
      `${i + 1}. **${c.rule}**`,
      `   ${labels.evidence}: \`${where(c)}\``,
      "",
      `   ${fence}${fenceLang(c.evidence_path)}`,
      ...c.evidence_snippet.split("\n").map((l) => `   ${l}`),
      `   ${fence}`,
    ].join("\n");
  });
  return [`# ${labels.title}`, "", labels.intro, "", `## ${labels.rules}`, "", rules.join("\n\n"), ""].join("\n");
}
