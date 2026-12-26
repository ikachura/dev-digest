/**
 * The headless turn-loop driver. Runs one Claude Agent SDK session and extracts what the session
 * ACTUALLY did (tools, subagents, skills, reads) — not its prose.
 */

import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import { DENIED_ELSEWHERE, DENIED_IN_REPO, DISALLOWED_TOOLS, EVAL_MODEL, MAX_TURNS, SPAWN_TOOLS, timeLeft } from "../config.js";
import { REPO_ROOT } from "../artifacts/paths.js";
import { sdkEnv } from "./env.js";
import { errorText, OUT_OF_TIME } from "./no-result.js";

export interface Metrics {
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  /** Total tool_use blocks seen (NOT deduplicated — a measure of work done). */
  toolCallCount: number;
}

export interface Result {
  text: string;
  toolsUsed: string[];
  subagents: string[];
  /** Skills activated via the Skill tool (workflow mode); name may be "plugin:skill". */
  skillsInvoked: string[];
  filesRead: string[];
  numTurns: number;
  /** Used up its turns: still a normal result, scored on what it wrote. */
  hitMaxTurns: boolean;
  /** Set when the provider gave no answer. Such a run is neither passed nor failed. */
  noResult?: string;
  metrics: Metrics;
}

export type Trace = Pick<Result, "subagents" | "filesRead" | "skillsInvoked" | "toolsUsed">;

export interface RunOptions {
  systemPrompt?: string;
  allowedTools?: string[];
  maxTurns?: number;
  cwd?: string;
  model?: string;
  timeoutMs?: number;
  /** ["project"] loads the on-disk instructions, skills and agents; default [] keeps the run isolated. */
  settingSources?: Array<"user" | "project" | "local">;
  /**
   * Early-stop hook. Called after every tool_use with the trace collected SO FAR; return true to
   * end the session. Lets a workflow case stop the moment its evidence is in (e.g. the subagent
   * was launched) instead of waiting for a heavy nested subagent to finish.
   */
  stopWhen?: (partial: Trace) => boolean;
}

export const NO_TOOLS_DIRECTIVE =
  "\n\nYou have NO tools available in this session. Do not attempt any tool calls. " +
  "Answer directly and completely from the information given in the prompt.";

/** Absolute (`//`): a single slash is relative to the settings source, and these settings have no file. */
export const DENIED_READS = [...DENIED_IN_REPO.map((p) => `/${REPO_ROOT}/${p}`), ...DENIED_ELSEWHERE].map((p) => `Read(${p})`);

/** SDK options of a run. The limits of a model under test are all here. */
export function buildOptions(opts: RunOptions, abortController: AbortController): Options {
  const allowedTools = opts.allowedTools ?? [];
  return {
    model: opts.model ?? EVAL_MODEL,
    maxTurns: opts.maxTurns ?? MAX_TURNS,
    // Without tools a prompt that says "read files" would loop on denied calls until max-turns.
    systemPrompt: allowedTools.length === 0 ? (opts.systemPrompt ?? "") + NO_TOOLS_DIRECTIVE : opts.systemPrompt,
    // `tools` decides what exists at all; `dontAsk` denies the rest; `disallowedTools` also covers subagents.
    tools: allowedTools,
    allowedTools,
    disallowedTools: [...DISALLOWED_TOOLS],
    permissionMode: "dontAsk",
    strictMcpConfig: true,
    settings: {
      // Outside the repository there are other sessions, notes and keys, and the answers are in some of them.
      permissions: { deny: [...DENIED_READS], blockReadsOutsideWorkingDirectories: true },
      disableAllHooks: true,
      disableSkillShellExecution: true,
    },
    cwd: opts.cwd ?? REPO_ROOT,
    settingSources: opts.settingSources ?? [],
    env: sdkEnv(),
    abortController,
  };
}

/** A run that never started. */
export const withoutResult = (noResult: string): Result => ({
  text: "",
  toolsUsed: [],
  subagents: [],
  skillsInvoked: [],
  filesRead: [],
  numTurns: 0,
  hitMaxTurns: false,
  noResult,
  metrics: { durationMs: 0, inputTokens: 0, outputTokens: 0, toolCallCount: 0 },
});

/** Run one headless Claude turn-loop and extract what it ACTUALLY did (not its prose). */
export async function runClaude(prompt: string, opts: RunOptions = {}): Promise<Result> {
  const timeoutMs = timeLeft(opts.timeoutMs);
  if (timeoutMs === 0) return withoutResult(OUT_OF_TIME);
  const abort = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    abort.abort();
  }, timeoutMs);

  const textParts: string[] = [];
  const tools: string[] = [];
  const subagents: string[] = [];
  const skills: string[] = [];
  const reads: string[] = [];
  /** Usage by message id: one message can arrive in several parts. */
  const usage = new Map<string, { input: number; output: number }>();
  let resultText = "";
  let noResult: string | undefined;
  let hitMaxTurns = false;
  let stoppedEarly = false;
  let finished = false;
  let numTurns = 0;
  let metrics: Pick<Metrics, "durationMs" | "inputTokens" | "outputTokens"> | undefined;
  const startedAt = Date.now();

  try {
    loop: for await (const msg of query({ prompt, options: buildOptions(opts, abort) })) {
      if (msg.type === "assistant") {
        numTurns++;
        const m = msg.message as { id?: string; usage?: { input_tokens?: number; output_tokens?: number } };
        usage.set(m.id ?? `turn-${numTurns}`, { input: m.usage?.input_tokens ?? 0, output: m.usage?.output_tokens ?? 0 });
        // What a subagent says or reads is not the work of the session under test.
        if (msg.parent_tool_use_id) continue;
        const isApiError = !!(msg as { error?: unknown }).error;
        for (const block of msg.message.content as any[]) {
          if (block.type === "text") {
            if (!isApiError) textParts.push(block.text);
          } else if (block.type === "tool_use") {
            tools.push(block.name);
            const input = block.input ?? {};
            if (SPAWN_TOOLS.has(block.name)) {
              const sub = input.subagent_type ?? input.agent_type ?? input.name;
              if (sub) subagents.push(sub);
            }
            if (block.name === "Read") {
              const fp = input.file_path ?? input.path;
              if (fp) reads.push(fp);
            }
            if (block.name === "Skill") {
              const s = input.skill ?? input.command;
              if (s) skills.push(s);
            }
            const partial = {
              subagents: [...new Set(subagents)],
              filesRead: reads,
              skillsInvoked: [...new Set(skills)],
              toolsUsed: [...new Set(tools)],
            };
            if (opts.stopWhen?.(partial)) {
              stoppedEarly = true;
              break loop; // the iterator's return() tears the session down
            }
          }
        }
      } else if (msg.type === "result") {
        finished = true;
        numTurns = msg.num_turns ?? numTurns;
        metrics = {
          durationMs: msg.duration_ms ?? 0,
          inputTokens: msg.usage?.input_tokens ?? 0,
          outputTokens: msg.usage?.output_tokens ?? 0,
        };
        if (msg.subtype === "error_max_turns") hitMaxTurns = true;
        else if (msg.subtype !== "success") noResult = `${msg.subtype}: ${(msg.errors ?? []).join("; ")}`;
        // An API error arrives as "success" with is_error and the error text as the result.
        else if (msg.is_error) noResult = `API error: ${msg.result}`;
        else resultText = msg.result ?? "";
      }
    }
  } catch (err) {
    // After a result message the SDK may still throw (e.g. for max-turns); the result stands.
    if (!finished) noResult = errorText(err);
  } finally {
    clearTimeout(timer);
  }
  if (timedOut && !finished) noResult = `no answer in ${Math.round(timeoutMs / 1000)} s`;

  const text = resultText || textParts.join("\n");
  if (!noResult && !hitMaxTurns && !stoppedEarly && !text.trim()) noResult = "empty answer";

  const sum = (key: "input" | "output") => [...usage.values()].reduce((a, u) => a + u[key], 0);
  return {
    text,
    toolsUsed: [...new Set(tools)],
    subagents: [...new Set(subagents)],
    skillsInvoked: [...new Set(skills)],
    filesRead: reads,
    numTurns,
    hitMaxTurns,
    noResult,
    metrics: {
      ...(metrics ?? { durationMs: Date.now() - startedAt, inputTokens: sum("input"), outputTokens: sum("output") }),
      toolCallCount: tools.length,
    },
  };
}
