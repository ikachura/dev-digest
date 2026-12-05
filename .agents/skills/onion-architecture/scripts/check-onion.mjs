#!/usr/bin/env node
// Onion-architecture import checker for server/src (no dependencies).
//
//   node .agents/skills/onion-architecture/scripts/check-onion.mjs            # fail on NEW violations
//   node .agents/skills/onion-architecture/scripts/check-onion.mjs --all      # list every violation
//   node .agents/skills/onion-architecture/scripts/check-onion.mjs --update-baseline
//
// Layers are assigned by file role (see SKILL.md §1). Known violations that existed when
// the rule was introduced live in baseline.json; only violations NOT in it fail the check.
// Fixing a baselined violation and re-running --update-baseline shrinks the list.

import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "../../../..");
const srcRoot = join(repoRoot, "server/src");
const baselinePath = join(here, "..", "baseline.json");
const args = new Set(process.argv.slice(2));

// ---- layer of a file (path relative to server/src, posix) ----
function layerOf(p) {
  if (/^(app|server)\.ts$/.test(p) || p === "platform/container.ts" || p === "modules/index.ts") return "composition";
  if (/^modules\/[^/]+\/index\.ts$/.test(p)) return "composition"; // module entry: registers routes
  if (/^db\/(seed|backfill|migrate)[^/]*\.ts$/.test(p)) return "composition"; // CLI scripts
  if (p.startsWith("vendor/") || p.startsWith("prompts/")) return "domain";
  if (p.startsWith("db/") || p.startsWith("adapters/")) return "infrastructure";
  if (p === "platform/errors.ts") return "domain";
  if (p.startsWith("platform/")) return "platform";
  if (!p.startsWith("modules/")) return "other";
  const parts = p.split("/");
  const file = parts.at(-1);
  if (file === "routes.ts" || p.startsWith("modules/_shared/")) return "presentation";
  if (file === "repository.ts" || parts.includes("repository") || file.endsWith(".repo.ts")) return "infrastructure";
  if (parts.includes("domain") || /^(helpers|constants|types|status)\.ts$/.test(file) || file.endsWith(".domain.ts")) return "domain";
  return "application"; // service.ts, executors, loaders, pipelines, other module logic
}

// ---- what each layer must NOT import ----
const SDKS = /^(fastify|@fastify\/|fastify-|drizzle-orm|postgres$|@octokit\/|octokit|openai|@anthropic-ai\/|simple-git|pino)/;
const FORBIDDEN = {
  domain: {
    pkg: SDKS,
    layers: ["application", "infrastructure", "presentation", "composition", "platform"],
    why: "domain stays pure: no frameworks, DB, adapters, services or routes",
  },
  application: {
    pkg: /^(fastify|@fastify\/|fastify-|drizzle-orm|postgres$|@octokit\/|octokit|openai|@anthropic-ai\/|simple-git)/,
    layers: ["presentation", "composition"],
    paths: [/^db\//, /^adapters\//],
    why: "application talks to IO only through its repository and container ports",
  },
  infrastructure: {
    pkg: /^(fastify|@fastify\/|fastify-)/,
    layers: ["application", "presentation", "composition"],
    why: "infrastructure implements ports; it never calls services or routes",
  },
  presentation: {
    pkg: /^(drizzle-orm|postgres$|@octokit\/|octokit|openai|@anthropic-ai\/|simple-git)/,
    layers: ["infrastructure", "composition"],
    paths: [/^db\//, /^adapters\//],
    why: "routes validate, call a service and map errors — no DB or adapters",
  },
};

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.ts$/.test(name) && !/\.(test|it\.test)\.ts$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function resolveTarget(fromFile, spec) {
  if (!spec.startsWith(".")) return null;
  const abs = resolve(dirname(fromFile), spec).replace(/\.js$/, ".ts");
  const candidates = [abs, abs + ".ts", join(abs, "index.ts")];
  const hit = candidates.find((c) => existsSync(c) && statSync(c).isFile()) ?? abs;
  return relative(srcRoot, hit).split(sep).join("/");
}

const violations = [];
for (const file of walk(srcRoot)) {
  const rel = relative(srcRoot, file).split(sep).join("/");
  const layer = layerOf(rel);
  const rule = FORBIDDEN[layer];
  if (!rule) continue;
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(IMPORT_RE)) {
    const spec = m[2] ?? m[3];
    const typeOnly = Boolean(m[1]);
    const target = resolveTarget(file, spec);
    let reason = null;
    if (!target && rule.pkg?.test(spec)) reason = `package '${spec}'`;
    // `import type { Container }` is the DI contract (a bag of ports) — allowed outside domain.
    const containerType = target === "platform/container.ts" && typeOnly && layer !== "domain";
    if (target && !containerType) {
      const tLayer = layerOf(target);
      if (rule.paths?.some((re) => re.test(target))) reason = `${target} (${tLayer})`;
      else if (rule.layers.includes(tLayer) && target !== rel) reason = `${target} (${tLayer})`;
    }
    if (reason) violations.push({ file: rel, layer, import: spec, reason, typeOnly, why: rule.why });
  }
}

const key = (v) => `${v.file} -> ${v.import}`;
const baseline = existsSync(baselinePath) ? new Set(JSON.parse(readFileSync(baselinePath, "utf8")).violations) : new Set();

if (args.has("--update-baseline")) {
  const list = [...new Set(violations.map(key))].sort();
  writeFileSync(baselinePath, JSON.stringify({ note: "Known onion violations; shrink, never grow. Regenerate with --update-baseline after FIXING one.", violations: list }, null, 2) + "\n");
  console.log(`baseline written: ${list.length} known violations`);
  process.exit(0);
}

const shown = args.has("--all") ? violations : violations.filter((v) => !baseline.has(key(v)));
for (const v of shown) {
  const tag = baseline.has(key(v)) ? "known" : "NEW  ";
  console.log(`${tag} [${v.layer}] ${v.file} imports ${v.reason}${v.typeOnly ? " (type-only)" : ""}\n       → ${v.why}`);
}
const fresh = violations.filter((v) => !baseline.has(key(v)));
const stale = [...baseline].filter((k) => !violations.some((v) => key(v) === k));
console.log(`\nonion check: ${violations.length} violations (${violations.length - fresh.length} known, ${fresh.length} new)`);
if (stale.length) console.log(`${stale.length} baseline entries are fixed — run --update-baseline to shrink the list`);
process.exit(fresh.length ? 1 : 0);
