#!/usr/bin/env node
// PreToolUse hook (Bash) for read-only subagents: architecture-reviewer (profile `arch`)
// and plan-verifier (profile `verify`). Allows only an explicit list of read-only
// commands; everything else is blocked with exit 2 (stderr goes back to the agent).
//
// Accepted shape:  [ALLOWED_ENV=value ...] [cd server|client|reviewer-core|mcp && ] <command>
// The <command> part may not contain shell metacharacters at all ( ; | & < > ` $ \ { } newline ),
// so no chaining, redirection, substitution or variable expansion can sneak in.
//
// Caveat: frontmatter hooks run only after the workspace trust dialog was accepted; the
// agents' own "Hard limits" repeat these rules as a second layer.
import { readFileSync } from "node:fs";

const profile = process.argv[2];
const block = (why) => {
  process.stderr.write(`readonly-bash(${profile}): blocked — ${why}. This agent may only run read-only checks; report what you need instead.\n`);
  process.exit(2);
};
if (profile !== "arch" && profile !== "verify") block("unknown profile");

let command;
try {
  command = JSON.parse(readFileSync(0, "utf8"))?.tool_input?.command;
} catch {
  block("unreadable hook input");
}
if (typeof command !== "string" || !command.trim()) block("empty command");
if (/[\n\r]/.test(command)) block("multi-line command");

let rest = command.trim();

// 1) Env assignments (before and/or after the cd prefix): only these names; values may
//    reference only $PATH / $HOME.
const ENV_OK = /^(PATH|pnpm_config_verify_deps_before_run|DOCKER_HOST|TESTCONTAINERS_[A-Z_]+)$/;
const stripEnv = () => {
  for (;;) {
    const m = rest.match(/^([A-Za-z_][A-Za-z0-9_]*)=(\S*)\s+/);
    if (!m) break;
    const [whole, name, value] = m;
    if (!ENV_OK.test(name)) block(`env var ${name} not allowed`);
    if (!/^[\w./~:@+=-]*$/.test(value.replaceAll("$PATH", "").replaceAll("$HOME", ""))) {
      block(`env value for ${name} not allowed`);
    }
    rest = rest.slice(whole.length);
  }
};
stripEnv();

// 2) One optional `cd <package> && ` prefix (env assignments may follow it).
rest = rest.replace(/^cd (server|client|reviewer-core|mcp)\/? && /, "");
stripEnv();

// 3) No metacharacters in the actual command.
if (/[;|&<>`$\\{}]/.test(rest)) block("shell metacharacters (; | & < > ` $ \\ { }) are not allowed");
rest = rest.replace(/\s+/g, " ").trim();

// 4) Flags. Package commands may use only the flags listed here: the tools know too many that write
//    files, update snapshots or keep running. The allowed git commands only write through --output.
const flags = rest.replace(/["']/g, "").split(" "); // the shell passes "-u" on as -u
const PACKAGE_FLAG = /^(--|--run|--noEmit|--pretty|-t|--testNamePattern|-p|--project|--root|--exclude|--no-file-parallelism|--(testNamePattern|project|root|exclude|testTimeout|hookTimeout|bail|pool)=\S*|--reporter=(verbose|dot|default|basic|json))$/;
if (/^(\S*\/)?(pnpm|npm|npx)$/.test(flags[0])) {
  const other = flags.find((word) => word.startsWith("-") && !PACKAGE_FLAG.test(word));
  if (other) block(`flag ${other} is not on the list of read-only flags`);
  if (flags.includes("tsc") && flags.includes("false")) block("tsc must run with --noEmit");
}
if (flags.some((word) => /^--(output|update-baseline|stamp)(=|$)/.test(word))) block("flag that writes files");

const NODE = String.raw`(\S*/)?node`;
const COMMON = [
  /^git (status|diff|log|show|merge-base|rev-parse|ls-files)( .*)?$/,
  /^git branch --show-current$/,
  new RegExp(String.raw`^${NODE} \.agents/skills/onion-architecture/scripts/check-onion\.mjs( --all)?$`),
  /^(bash )?(\.\/)?scripts\/check-shared-sync\.sh$/,
  new RegExp(String.raw`^${NODE} \.agents/skills/pr-self-review/scripts/route-skills\.mjs( --checks)?( --base \S+)?$`),
];
// Binaries may be called by absolute path (nvm lazy-load shell functions shadow bare
// `pnpm`/`npm`/`npx` even with a PATH= prefix).
const BIN = (name) => String.raw`(\S*/)?${name}`;
const VERIFY = [
  new RegExp(String.raw`^${BIN("pnpm")} (typecheck|test)( .*)?$`),
  new RegExp(String.raw`^${BIN("pnpm")} exec (vitest run|tsc --noEmit)( .*)?$`),
  new RegExp(String.raw`^${BIN("npm")} run typecheck$`),
  new RegExp(String.raw`^${BIN("npm")} test( .*)?$`),
  new RegExp(String.raw`^${BIN("npx")} vitest run( .*)?$`),
];

const allowed = profile === "verify" ? [...COMMON, ...VERIFY] : COMMON;
if (!allowed.some((re) => re.test(rest))) block(`"${rest}" is not on the ${profile} allowlist`);
process.exit(0);
