/**
 * Load a skill / agent artifact from disk as text, to inject as a system prompt. This is what
 * makes skillTask/agentTask measure the artifact's CONTENT in isolation.
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { AGENT_TOOLS } from "../config.js";
import { SKILLS_DIR, AGENTS_DIR } from "./paths.js";

function stripFrontmatter(md: string): string {
  if (md.startsWith("---")) {
    const end = md.indexOf("\n---", 3);
    if (end !== -1) return md.slice(end + 4).replace(/^\n+/, "");
  }
  return md;
}

/** SKILL.md plus every references/*.md — the full payload the harness would assemble. */
export function skillContent(skillName: string): string {
  const dir = join(SKILLS_DIR, skillName);
  const skillMd = join(dir, "SKILL.md");
  if (!existsSync(skillMd)) throw new Error(`SKILL.md not found: ${skillMd}`);
  const parts = [readFileSync(skillMd, "utf8")];
  const refs = join(dir, "references");
  if (existsSync(refs)) {
    for (const f of readdirSync(refs).filter((f) => f.endsWith(".md")).sort()) {
      parts.push(`\n\n## Reference: ${f}\n\n${readFileSync(join(refs, f), "utf8")}`);
    }
  }
  return parts.join("\n");
}

/**
 * The tools an agent under test gets: those it DECLARES in its frontmatter (`tools: Read, Grep`)
 * that are also in the fixed read-only list. Unknown names, MCP tools and everything that acts are
 * dropped. `*` / "All tools" means the whole read-only list. No `tools:` line → no tools.
 */
export function readOnlyTools(definition: string): string[] {
  const end = definition.startsWith("---") ? definition.indexOf("\n---", 3) : -1;
  const line = (end === -1 ? "" : definition.slice(0, end)).match(/^tools:\s*(.+)$/m);
  if (!line) return [];
  const raw = line[1].trim();
  if (raw === "*" || /all tools/i.test(raw)) return [...AGENT_TOOLS];
  const declared = raw.replace(/^\[|\]$/g, "").split(",").map((t) => t.trim());
  return AGENT_TOOLS.filter((t) => declared.includes(t));
}

/** The agent's whole file, frontmatter included. */
export function agentFile(agentName: string): string {
  const f = join(AGENTS_DIR, `${agentName}.md`);
  if (!existsSync(f)) throw new Error(`agent not found: ${f}`);
  return readFileSync(f, "utf8");
}

/** An agent definition with its frontmatter stripped (the behavioral prompt only). */
export const agentContent = (agentName: string): string => stripFrontmatter(agentFile(agentName));

export const agentTools = (agentName: string): string[] => readOnlyTools(agentFile(agentName));
