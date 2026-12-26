/**
 * Child-process environment for the SDK. Two supported backends:
 *
 *   subscription (default) — strip any API key so the SDK uses the Claude Code subscription.
 *   openrouter             — point the SDK at OpenRouter's Anthropic-compatible endpoint.
 *
 * The whole harness (subagents, skills, tool use, project instructions) still runs inside the
 * Agent SDK; only the model inference is redirected. Select with EVAL_BACKEND=openrouter.
 */

import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { EVAL_BACKEND, EVAL_MODEL } from "../config.js";

/** Credentials the model under test never needs: they stay out of the child environment. */
const SECRET_ENV = /(_API_KEY|_TOKEN|_SECRET|_PASSWORD|_PAT)$/i;
const KEEP_ENV = new Set(["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]);

export function scrubSecrets(source: NodeJS.ProcessEnv): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(source)) {
    if (v === undefined) continue;
    if (SECRET_ENV.test(k) && !KEEP_ENV.has(k)) continue;
    env[k] = v;
  }
  return env;
}

/** The OpenRouter key: the environment first, then the file of the DevDigest settings. Never print it. */
export function openRouterKey(): string {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY;
  const file = join(homedir(), ".devdigest", "secrets.json");
  if (existsSync(file)) {
    const key = (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>).OPENROUTER_API_KEY;
    if (typeof key === "string" && key) return key;
  }
  throw new Error("OPENROUTER_API_KEY is missing");
}

/** An empty settings folder: the child finds no Claude login there, on disk or in the keychain. */
let ownConfig: string | undefined;

export function sdkEnv(source: NodeJS.ProcessEnv = process.env, backend = EVAL_BACKEND): Record<string, string> {
  const env = scrubSecrets(source);

  if (backend === "openrouter") {
    // Started from a Claude Code session, the child would inherit how that session signs in, and send
    // the user's Claude login to OpenRouter instead of the key. Nothing of it may stay.
    for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC)/i.test(k)) delete env[k];
    env.CLAUDE_CONFIG_DIR = ownConfig ??= mkdtempSync(join(tmpdir(), "evals-claude-"));
    // No trailing slash: the SDK appends the path itself.
    env.ANTHROPIC_BASE_URL = (process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api").replace(/\/$/, "");
    env.ANTHROPIC_AUTH_TOKEN = openRouterKey();
    env.ANTHROPIC_API_KEY = ""; // blank, not deleted — stops the SDK falling back to Anthropic auth
    // A subagent with `model: sonnet` must stay on the model of this run.
    env.ANTHROPIC_DEFAULT_OPUS_MODEL = EVAL_MODEL;
    env.ANTHROPIC_DEFAULT_SONNET_MODEL = EVAL_MODEL;
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL = EVAL_MODEL;
    env.CLAUDE_CODE_SUBAGENT_MODEL = EVAL_MODEL;
    return env;
  }

  // A key in the environment wins over the subscription: every run would silently bill API tokens.
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  return env;
}
