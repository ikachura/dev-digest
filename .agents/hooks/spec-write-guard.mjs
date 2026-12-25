#!/usr/bin/env node
// PreToolUse hook (Edit|Write) for the spec-creator subagent. Blocks with exit 2 (stderr goes
// back to the agent) unless ALL of these hold:
//   1. the file is a Markdown spec directly inside specs/ or <package>/specs/;
//      README.md and *.plan.md are not specs;
//   2. it is in the same module as the first file this agent instance wrote (module lock);
//   3. a new file is named SPEC-NN-<slug>.md, NN is unused in every module, status is draft;
//   4. the write does not approve a spec: only the user does, through the main session.
//      An approved or implemented spec must go back to draft before its text changes.
//
// The hook cannot know which module the caller assigned: the lock only keeps one run inside one
// module. The assignment itself is the caller's and the agent prompt's job.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const block = (why) => {
  process.stderr.write(`spec-write-guard: blocked — ${why}\n`);
  process.exit(2);
};

const root = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), "../.."));
// e2e/ is absent on purpose: e2e/specs/ holds flow JSON, so e2e-only specs go to the root specs/.
const SPEC_DIRS = ["specs", "server/specs", "client/specs", "reviewer-core/specs", "mcp/specs"];

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  block("unreadable hook input");
}
const tool = input?.tool_name;
const args = input?.tool_input ?? {};
if (tool !== "Edit" && tool !== "Write") block(`tool ${tool} is not allowed`);
if (typeof args.file_path !== "string" || !args.file_path) block("no file_path");

// Resolve symlinks and `..` through the nearest existing ancestor.
const realOf = (path) => {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(realOf(parent), basename(path));
};
const target = realOf(isAbsolute(args.file_path) ? resolve(args.file_path) : resolve(input.cwd ?? root, args.file_path));
const rel = relative(root, target);
const specDir = dirname(rel);
const name = basename(rel);
const lower = name.toLowerCase(); // the macOS file system ignores case

// 1) Location.
if (!SPEC_DIRS.includes(specDir)) block(`${rel} is outside the spec folders (${SPEC_DIRS.join(", ")})`);
if (!lower.endsWith(".md")) block("specs are .md files");
if (lower === "readme.md") block("specs/README.md is not a spec; propose the change in your report");
if (lower.endsWith(".plan.md")) block("plans belong to the implementation-planner and the main session");

// 3) New files: name and number.
const isNew = !existsSync(target);
if (isNew) {
  const id = name.match(/^SPEC-(\d{2,})-[a-z0-9]+(-[a-z0-9]+)*\.md$/)?.[1];
  if (!id) block("a new spec is named SPEC-NN-<kebab-slug>.md");
  for (const dir of SPEC_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    const taken = readdirSync(abs).find((f) => Number(f.match(/^SPEC-(\d+)-/)?.[1]) === Number(id));
    if (taken) block(`SPEC-${id} is already used by ${dir}/${taken}; numbers are unique across all modules`);
  }
}

// 4) Status.
const before = isNew ? "" : readFileSync(target, "utf8");
let after = args.content;
if (tool === "Edit") {
  const { old_string: from, new_string: to } = args;
  if (typeof from !== "string" || typeof to !== "string") block("incomplete Edit input");
  // The Edit tool also matches typographic quotes, so it could change text this hook does not see.
  if (from !== "" && !before.includes(from)) block("old_string is not in the file exactly as given; copy it from the file");
  after = args.replace_all ? before.replaceAll(from, () => to) : before.replace(from, () => to);
}
if (typeof after !== "string") block("no content");
// The status is the last field of the `# Spec:` line, and nothing may follow it. Specs older than
// SPEC-01 have a line of their own.
const headerOf = (text) => text.match(/^# Spec:.*$/m)?.[0].trimEnd();
const statusOf = (text) => {
  const header = headerOf(text);
  if (header === undefined) return text.match(/^[\s*]*Status:[\s*]*([a-z]+)/im)?.[1].toLowerCase();
  return header.match(/ \| Status: (draft|approved|implemented)$/)?.[1];
};
// A second status above the first section would show one thing to a reader and another to this hook.
if ((after.split(/^## /m)[0].match(/\bStatus[\s*]*:/gi) ?? []).length > 1) block('only one "Status:" may stand above the first section');
const newHeader = headerOf(after);
if (headerOf(before) !== undefined && newHeader === undefined) block('the "# Spec: …" header may not be removed');
if (newHeader !== undefined && (statusOf(after) === undefined || newHeader.split(/\|\s*Status:/i).length !== 2)) {
  block('the "# Spec: …" header ends with one status field: "| Status: draft"');
}
const [was, now] = [statusOf(before), statusOf(after)];
if (isNew && !after.startsWith("# Spec: ")) block("a new spec starts with its \"# Spec: …\" header line");
if (isNew && now !== "draft") block('a new spec starts with "Status: draft"');
if (was && !now) block("the Status field may not be removed");
if (now !== was && (now === "approved" || now === "implemented")) {
  block(`only the main session sets "Status: ${now}", after the user's explicit yes`);
}
if (was === now && (was === "approved" || was === "implemented") && before !== after) {
  block(`this spec is ${was}: first set "Status: draft", then edit; the user approves it again`);
}

// 2) Module lock, last, so a rejected write never pins the module.
const run = input.agent_id ?? input.session_id;
if (!run) block("no agent_id or session_id in the hook input");
const lockDir = join(tmpdir(), "devdigest-spec-guard");
const lock = join(lockDir, createHash("sha256").update(`${root}:${run}`).digest("hex"));
if (existsSync(lock)) {
  const pinned = readFileSync(lock, "utf8");
  if (pinned !== specDir) block(`this run writes in ${pinned}/ only; ${specDir}/ needs its own spec-creator run`);
} else {
  mkdirSync(lockDir, { recursive: true });
  writeFileSync(lock, specDir);
}
process.exit(0);
