#!/usr/bin/env node
// PR self-review router (no dependencies).
//
// Collects ALL open changes of the branch — commits since the merge-base with the base
// branch, staged, unstaged and untracked files — and maps each changed file to the review
// skills that apply to it (routing.json). UI skills only ever get client files, backend
// skills only server files.
//
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs            # markdown plan
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --json     # machine-readable
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --checks   # + run mechanical checks
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --base origin/main
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --stamp pass|fail  # record result for HEAD
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --verify   # exit 1 unless HEAD has a pass stamp
//   node .agents/skills/pr-self-review/scripts/route-skills.mjs --hook     # PreToolUse mode: payload on stdin, exit 2 blocks

import { readFileSync, writeFileSync, existsSync, statSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(readFileSync(join(here, "..", "routing.json"), "utf8"));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

// ---- --hook: Claude Code PreToolUse payload on stdin. Only a real `gh pr create` invocation
// (line start or after && || ; | $( — not inside quotes, backticks or prose) is gated. ----
if (flag("--hook")) {
  let command = "";
  try {
    command = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command ?? "";
  } catch {}
  const invocation = /(^|&&|\|\||;|\||\$\()\s*(\w+=\S*\s+)*(\S*\/)?gh\s+pr\s+create\b/m;
  if (!invocation.test(command)) process.exit(0);
  argv.push("--verify");
}

const git = (cmd) => execSync(`git ${cmd}`, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const repoRoot = git("rev-parse --show-toplevel");
process.chdir(repoRoot);
const stampPath = resolve(git("rev-parse --git-path pr-self-review.json"));
const head = git("rev-parse HEAD");

// ---- --verify: used by the pre-PR hook ----
if (flag("--verify")) {
  const stamp = existsSync(stampPath) ? JSON.parse(readFileSync(stampPath, "utf8")) : null;
  if (stamp?.head === head && stamp.result === "pass") {
    console.log(`pr-self-review: pass recorded for ${head.slice(0, 7)} at ${stamp.at}`);
    process.exit(0);
  }
  const why = !stamp
    ? "no self-review recorded"
    : stamp.head !== head
      ? `last self-review was for ${stamp.head.slice(0, 7)}, HEAD is ${head.slice(0, 7)}`
      : `last self-review result is "${stamp.result}"`;
  console.error(`pr-self-review: ${why}. Ask the user to run /pr-self-review (manual-only skill) before opening a PR.`);
  process.exit(flag("--hook") ? 2 : 1);
}

// ---- base branch ----
function resolveBase() {
  const wanted = opt("--base");
  const candidates = wanted ? [wanted] : ["main", "origin/main", "master", "origin/master"];
  for (const ref of candidates) {
    try {
      return { ref, sha: git(`merge-base HEAD ${ref}`) };
    } catch {}
  }
  throw new Error(`cannot find merge-base with ${candidates.join(" / ")}; pass --base <ref>`);
}
const base = resolveBase();

// ---- changed files ----
const lines = (s) => s.split("\n").map((l) => l.trim()).filter(Boolean);
const committed = lines(git(`diff --name-status ${base.sha} HEAD`));
const working = lines(git("diff --name-status HEAD"));
const untracked = lines(git("ls-files --others --exclude-standard"));

const files = new Map(); // path -> status (A/M/D/R)
for (const l of [...committed, ...working]) {
  const [status, ...paths] = l.split("\t");
  const path = paths.at(-1); // renames: take the new path
  files.set(path, status[0]);
}
for (const p of untracked) files.set(p, "A");

// ---- glob matching ----
function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      i++;
      if (glob[i + 1] === "/") {
        i++;
        re += "(?:.*/)?";
      } else re += ".*";
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else if (c === "{") {
      const end = glob.indexOf("}", i);
      re += "(?:" + glob.slice(i + 1, end).split(",").map((s) => s.replace(/[.+^$()|[\]\\]/g, "\\$&")).join("|") + ")";
      i = end;
    } else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + "$");
}
const cache = new Map();
const matches = (path, globs = []) =>
  globs.some((g) => {
    if (!cache.has(g)) cache.set(g, globToRegex(g));
    return cache.get(g).test(path);
  });

const readSafe = (p) => {
  try {
    return statSync(p).isFile() ? readFileSync(p, "utf8") : "";
  } catch {
    return "";
  }
};

// ---- route ----
const live = [...files].filter(([p, s]) => s !== "D" && !matches(p, config.ignore)).map(([p]) => p).sort();
const deleted = [...files].filter(([, s]) => s === "D").map(([p]) => p).sort();

const routed = {};
const covered = new Set();
for (const [skill, rule] of Object.entries(config.skills)) {
  if (skill.startsWith("$")) continue;
  const contains = rule.contains ? new RegExp(rule.contains) : null;
  const hit = live.filter(
    (p) => matches(p, rule.paths) && !matches(p, rule.exclude) && (!contains || contains.test(readSafe(p))),
  );
  if (hit.length) {
    routed[skill] = { scope: rule.scope, files: hit };
    hit.forEach((p) => covered.add(p));
  }
}
const unrouted = live.filter((p) => !covered.has(p));

// ---- mechanical checks ----
const checks = [];
if (flag("--checks")) {
  for (const [name, check] of Object.entries(config.checks)) {
    if (name.startsWith("$")) continue;
    if (!live.concat(deleted).some((p) => matches(p, check.when))) {
      checks.push({ name, status: "skipped" });
      continue;
    }
    // Run with this very Node binary: avoids nvm lazy-load shims in non-interactive shells.
    const cmd = check.cmd.replace(/^node /, `"${process.execPath}" `);
    const r = spawnSync(cmd, { shell: true, encoding: "utf8" });
    checks.push({ name, status: r.status === 0 ? "pass" : "fail", output: (r.stdout + r.stderr).trim() });
  }
}

const fingerprint = createHash("sha256").update(JSON.stringify([...files].sort())).digest("hex").slice(0, 12);
const result = { base: base.ref, baseSha: base.sha, head, fingerprint, changed: live.length, deleted, routed, unrouted, checks };

// ---- --stamp ----
const stamp = opt("--stamp");
if (stamp) {
  if (!["pass", "fail"].includes(stamp)) throw new Error("--stamp takes pass|fail");
  const dirty = working.length + untracked.length;
  writeFileSync(stampPath, JSON.stringify({ head, base: base.ref, fingerprint, result: stamp, uncommitted: dirty, at: new Date().toISOString() }, null, 2));
  console.log(`pr-self-review: recorded "${stamp}" for ${head.slice(0, 7)} (${stampPath})`);
  if (dirty) console.log(`warning: ${dirty} uncommitted file(s) were reviewed but are NOT part of HEAD — commit them, then re-run the review.`);
  process.exit(0);
}

if (flag("--json")) {
  console.log(JSON.stringify(result, null, 2));
} else {
  const out = [];
  out.push(`# PR self-review plan`);
  out.push(`base: ${base.ref} (${base.sha.slice(0, 7)}) · HEAD ${head.slice(0, 7)} · ${live.length} changed, ${deleted.length} deleted · committed ${committed.length}, uncommitted ${working.length}, untracked ${untracked.length}`);
  for (const scope of ["ui", "backend", "shared", "docs"]) {
    const skills = Object.entries(routed).filter(([, r]) => r.scope === scope);
    if (!skills.length) continue;
    out.push(`\n## ${scope}`);
    for (const [skill, r] of skills) {
      out.push(`\n### ${skill} (${r.files.length})`);
      r.files.forEach((p) => out.push(`- ${p}`));
    }
  }
  if (unrouted.length) {
    out.push(`\n## no skill — general review only (${unrouted.length})`);
    // Collapse folders with many files (e.g. a vendored skill) into one line.
    const groups = new Map();
    for (const p of unrouted) {
      const parts = p.split("/");
      const key = parts.length > 3 ? parts.slice(0, 3).join("/") + "/" : p;
      groups.set(key, [...(groups.get(key) ?? []), p]);
    }
    for (const [key, ps] of groups) {
      if (ps.length > 5) out.push(`- ${key}** (${ps.length} files)`);
      else ps.forEach((p) => out.push(`- ${p}`));
    }
  }
  if (deleted.length) {
    out.push(`\n## deleted (${deleted.length}) — check nothing still imports them`);
    deleted.forEach((p) => out.push(`- ${p}`));
  }
  if (checks.length) {
    out.push(`\n## mechanical checks`);
    for (const c of checks) {
      out.push(`- ${c.name}: ${c.status}`);
      if (c.status === "fail") out.push("```\n" + c.output.split("\n").slice(-25).join("\n") + "\n```");
    }
  }
  console.log(out.join("\n"));
}
process.exit(checks.some((c) => c.status === "fail") ? 2 : 0);
