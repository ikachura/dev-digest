/**
 * Content-tier runner selection. Content-only calls (skillTask, the judge) can run on any
 * OpenAI-compatible backend, so under EVAL_BACKEND=openrouter they go through run-openrouter.
 *
 * Tool-using tiers (agentTask, workflowTask) do NOT use this — they call runClaude directly,
 * because only the Agent SDK produces the subagent/skill/file-read trace they assert on.
 */

import { EVAL_BACKEND } from "../config.js";
import { runClaude, type Result, type RunOptions } from "./run-claude.js";
import { runOpenRouter } from "./run-openrouter.js";

export function runContent(prompt: string, opts: RunOptions = {}): Promise<Result> {
  return EVAL_BACKEND === "openrouter" ? runOpenRouter(prompt, opts) : runClaude(prompt, opts);
}
