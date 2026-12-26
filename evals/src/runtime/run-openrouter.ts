/**
 * Direct OpenAI-compatible runtime for the CONTENT tier (skill cases and the judge). Talks to
 * OpenRouter with a plain chat.completions call, so non-Anthropic models work natively.
 *
 * It has NO tools, subagents or skills. agentTask and workflowTask stay on the Claude Agent SDK
 * (run-claude.ts), the only runtime that produces the trace those tiers assert on.
 */

import OpenAI from "openai";
import { EVAL_MODEL, OPENROUTER_MAX_TOKENS, timeLeft } from "../config.js";
import { openRouterKey } from "./env.js";
import { errorText, OUT_OF_TIME } from "./no-result.js";
import { NO_TOOLS_DIRECTIVE, withoutResult, type Result, type RunOptions } from "./run-claude.js";

const BASE_URL = (process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1").replace(/\/$/, "");

/** Run one content-only turn against an OpenAI-compatible endpoint and shape it as a Result. */
export async function runOpenRouter(prompt: string, opts: RunOptions = {}): Promise<Result> {
  const limit = timeLeft(opts.timeoutMs);
  if (limit === 0) return withoutResult(OUT_OF_TIME);
  const client = new OpenAI({ apiKey: openRouterKey(), baseURL: BASE_URL, timeout: limit, maxRetries: 2 });
  // The timeout of the client counts per try; this one is for all tries together.
  const signal = AbortSignal.timeout(limit);

  const started = Date.now();
  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let noResult: string | undefined;
  try {
    const res = await client.chat.completions.create({
      model: opts.model ?? EVAL_MODEL,
      temperature: 0,
      max_tokens: OPENROUTER_MAX_TOKENS,
      messages: [
        { role: "system", content: (opts.systemPrompt ?? "") + NO_TOOLS_DIRECTIVE },
        { role: "user", content: prompt },
      ],
    }, { signal });
    inputTokens = res.usage?.prompt_tokens ?? 0;
    outputTokens = res.usage?.completion_tokens ?? 0;
    // OpenRouter can answer HTTP 200 without choices, or with an error inside the choice.
    const choice = res.choices?.[0];
    const upstream = (res as unknown as { error?: { message?: string } }).error?.message;
    text = choice?.message?.content ?? "";
    if (!choice) noResult = `no choices${upstream ? `: ${upstream}` : ""}`;
    else if ((choice.finish_reason as string) === "error") noResult = `provider error${upstream ? `: ${upstream}` : ""}`;
    else if (!text.trim()) noResult = "empty answer";
  } catch (err) {
    noResult = signal.aborted ? `no answer in ${Math.round(limit / 1000)} s` : errorText(err);
  }

  return {
    text,
    toolsUsed: [],
    subagents: [],
    skillsInvoked: [],
    filesRead: [],
    numTurns: 1,
    hitMaxTurns: false,
    noResult,
    metrics: { durationMs: Date.now() - started, inputTokens, outputTokens, toolCallCount: 0 },
  };
}
