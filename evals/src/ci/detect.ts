/**
 * Which evals does this pull request (or manual start) need?
 *
 *   .agents/skills/<name>/**  evals/skills/<name>/**   → this skill
 *   .agents/agents/<name>.md  evals/agents/<name>/**   → this agent
 *   AGENTS.md, CLAUDE.md, .claude/settings.json, any agent, evals/workflow/**, evals/src/** → workflow
 *
 * `.claude/skills` and `.claude/agents` are links to `.agents/`, so git shows only `.agents/` paths.
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { AGENTS_DIR, EVALS_DIR, REPO_ROOT, SKILLS_DIR } from "../artifacts/paths.js";

export interface Repo {
  skills: string[];
  agents: string[];
  /** Folders in evals/skills and evals/agents that have an eval file. */
  skillEvals: string[];
  agentEvals: string[];
}

export interface Plan {
  skills: string[];
  agents: string[];
  workflow: boolean;
  /** Changed, but nobody wrote evals for them. */
  noEvals: string[];
  errors: string[];
}

export const NAME = /^[a-z0-9-]+$/;
const WORKFLOW = /^(AGENTS\.md|CLAUDE\.md|\.claude\/settings\.json|evals\/workflow\/.+|evals\/src\/.+)$/;

const quoted = (names: string[]) => names.map((n) => JSON.stringify(n)).join(", ");

/** Mistakes in the repository itself: names that are not safe, evals of something that no longer exists. */
function repoErrors(r: Repo): string[] {
  const bad = [...r.skills, ...r.agents, ...r.skillEvals, ...r.agentEvals].filter((n) => !NAME.test(n));
  const orphans = [
    ...r.skillEvals.filter((n) => !r.skills.includes(n)).map((n) => `evals/skills/${n}`),
    ...r.agentEvals.filter((n) => !r.agents.includes(n)).map((n) => `evals/agents/${n}`),
  ];
  return [
    ...(bad.length ? [`names must match ${NAME.source}: ${quoted([...new Set(bad)])}`] : []),
    ...orphans.map((o) => `${quoted([o])} has evals, but its skill or agent does not exist`),
  ];
}

export function fromChanges(changed: string[], repo: Repo): Plan {
  const skills = new Set<string>();
  const agents = new Set<string>();
  let workflow = false;
  for (const f of changed) {
    if (WORKFLOW.test(f)) workflow = true;
    if (basename(f) === "README.md") continue;
    const skill = f.match(/^(?:\.agents|\.claude|evals)\/skills\/([^/]+)\//)?.[1];
    const agent = f.match(/^(?:\.agents|\.claude)\/agents\/([^/]+)\.md$/)?.[1];
    const agentEval = f.match(/^evals\/agents\/([^/]+)\//)?.[1];
    if (skill) skills.add(skill);
    if (agent) workflow = true;
    if (agent ?? agentEval) agents.add((agent ?? agentEval)!);
  }
  const bad = [...skills, ...agents].filter((n) => !NAME.test(n));
  const has = (evals: string[]) => (n: string) => evals.includes(n);
  const exists = (n: string) => repo.skills.includes(n) || repo.agents.includes(n);
  return {
    skills: [...skills].filter(has(repo.skillEvals)).sort(),
    agents: [...agents].filter(has(repo.agentEvals)).sort(),
    workflow,
    noEvals: [
      ...[...skills].filter((n) => exists(n) && !has(repo.skillEvals)(n)).map((n) => `skills/${n}`),
      ...[...agents].filter((n) => exists(n) && !has(repo.agentEvals)(n)).map((n) => `agents/${n}`),
    ].sort(),
    errors: [...(bad.length ? [`names must match ${NAME.source}: ${quoted(bad)}`] : []), ...repoErrors(repo)],
  };
}

/** A manual start: `skills/<name>`, `agents/<name>`, `workflow` or `all`. */
export function fromTarget(target: string, repo: Repo): Plan {
  const none = { skills: [], agents: [], workflow: false, noEvals: [], errors: repoErrors(repo) };
  if (target === "all") return { ...none, skills: repo.skillEvals, agents: repo.agentEvals, workflow: true };
  if (target === "workflow") return { ...none, workflow: true };
  const [tier, name] = [target.split("/")[0], target.split("/").slice(1).join("/")];
  if (tier === "skills" && repo.skillEvals.includes(name)) return { ...none, skills: [name] };
  if (tier === "agents" && repo.agentEvals.includes(name)) return { ...none, agents: [name] };
  const valid = [...repo.skillEvals.map((n) => `skills/${n}`), ...repo.agentEvals.map((n) => `agents/${n}`), "workflow", "all"];
  return { ...none, errors: [`${quoted([target])} has no evals. Valid targets: ${valid.join(", ")}`, ...none.errors] };
}

export function readRepo(): Repo {
  const withEvals = (tier: string) => {
    const dir = join(EVALS_DIR, tier);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((n) => existsSync(join(dir, n, `${n}.eval.ts`))).sort();
  };
  return {
    skills: readdirSync(SKILLS_DIR).filter((n) => existsSync(join(SKILLS_DIR, n, "SKILL.md"))),
    agents: readdirSync(AGENTS_DIR).filter((f) => f.endsWith(".md") && f !== "README.md").map((f) => f.slice(0, -3)),
    skillEvals: withEvals("skills"),
    agentEvals: withEvals("agents"),
  };
}

/** What the plan says, for the log and the job summary. */
export function describePlan(p: Plan): string[] {
  const list = (names: string[]) => names.join(", ") || "none";
  return [
    `skills: ${list(p.skills)}`,
    `agents: ${list(p.agents)}`,
    `workflow: ${p.workflow ? "yes" : "no"}`,
    ...(p.noEvals.length ? [`no evals: ${p.noEvals.join(", ")}`] : []),
  ];
}

function main(): void {
  const { BASE_SHA, TARGET, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  const repo = readRepo();
  let plan: Plan;
  if (TARGET) plan = fromTarget(TARGET, repo);
  else {
    if (!BASE_SHA || !/^[0-9a-f]{40}$/.test(BASE_SHA)) throw new Error("BASE_SHA is not a commit");
    const diff = execFileSync("git", ["diff", "--name-only", "-z", "--no-renames", `${BASE_SHA}...HEAD`], { cwd: REPO_ROOT, encoding: "utf8" });
    plan = fromChanges(diff.split("\0").filter(Boolean), repo);
  }
  if (plan.errors.length) {
    for (const e of plan.errors) console.log(`::error::${e.replace(/[\r\n%]/g, " ")}`);
    process.exit(1);
  }
  const lines = describePlan(plan);
  console.log(lines.join("\n"));
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `### Evals of this run\n\n${lines.map((l) => `- ${l}`).join("\n")}\n`);
  if (GITHUB_OUTPUT) {
    appendFileSync(GITHUB_OUTPUT, `skills=${JSON.stringify(plan.skills)}\nagents=${JSON.stringify(plan.agents)}\nworkflow=${plan.workflow}\n`);
  }
}

if (process.argv[1]?.endsWith("detect.ts")) main();
