import { describe, expect, it, vi } from "vitest";

/** An outage or an empty answer is "no result", never an answer that gets scored. */

const sdk = vi.hoisted(() => ({ messages: [] as unknown[], error: undefined as Error | undefined, hang: false }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: ({ options }: { options: { abortController: AbortController } }) =>
    (async function* () {
      yield* sdk.messages;
      if (sdk.hang) {
        await new Promise((_, reject) => options.abortController.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      }
      if (sdk.error) throw sdk.error;
    })(),
}));
const chat = vi.hoisted(() => ({ reply: undefined as unknown, error: undefined as Error | undefined }));
vi.mock("openai", () => ({
  default: class {
    chat = { completions: { create: async () => { if (chat.error) throw chat.error; return chat.reply; } } };
  },
}));
vi.mock("./env.js", () => ({ sdkEnv: () => ({}), openRouterKey: () => "test" }));

const { runClaude } = await import("./run-claude.js");
const { runOpenRouter } = await import("./run-openrouter.js");

const said = (text: string, extra = {}) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { id: text, usage: { input_tokens: 10, output_tokens: 5 }, content: [{ type: "text", text }] },
  ...extra,
});
const used = (name: string, input: object) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { id: name, usage: { input_tokens: 100, output_tokens: 7 }, content: [{ type: "tool_use", name, input }] },
});
const end = (o: object) => ({ type: "result", num_turns: 2, duration_ms: 9, usage: { input_tokens: 1, output_tokens: 1 }, ...o });

function session(messages: unknown[], o: { error?: Error; hang?: boolean } = {}) {
  sdk.messages = messages;
  sdk.error = o.error;
  sdk.hang = o.hang ?? false;
}

describe("runClaude", () => {
  it("returns the answer of a normal session", async () => {
    session([said("hello"), end({ subtype: "success", result: "hello" })]);
    expect(await runClaude("x")).toMatchObject({ text: "hello", noResult: undefined, hitMaxTurns: false });
  });

  it.each([
    ["an API error that arrives as success", [end({ subtype: "success", is_error: true, result: "529 overloaded" })], {}, /529/],
    ["an execution error", [said("part"), end({ subtype: "error_during_execution", errors: ["boom"] })], {}, /boom/],
    ["an exception", [said("part")], { error: new Error("spawn failed") }, /spawn failed/],
    ["an empty answer", [end({ subtype: "success", result: "" })], {}, /empty/],
  ])("has no result after %s", async (_n, messages, o, reason) => {
    session(messages, o);
    expect((await runClaude("x")).noResult).toMatch(reason);
  });

  it("has no result after a time-out", async () => {
    session([said("part")], { hang: true });
    expect((await runClaude("x", { timeoutMs: 20 })).noResult).toMatch(/no answer in/);
  });

  it.each([[[said("part")], "part"], [[], ""]])("treats used-up turns as a normal result", async (messages, text) => {
    session([...messages, end({ subtype: "error_max_turns", errors: [] })], { error: new Error("max turns") });
    expect(await runClaude("x")).toMatchObject({ text, hitMaxTurns: true, noResult: undefined });
  });

  it("keeps the text of subagents and API error messages out of the answer", async () => {
    session([said("mine"), said("nested", { parent_tool_use_id: "t1" }), said("API Error", { error: "rate_limit" }), end({ subtype: "error_max_turns" })]);
    expect((await runClaude("x")).text).toBe("mine");
  });

  it("does not count what a subagent reads", async () => {
    const nested = { ...used("Read", { file_path: "server/AGENTS.md" }), parent_tool_use_id: "t1" };
    session([used("Agent", { subagent_type: "helper" }), nested, end({ subtype: "success", result: "ok" })]);
    expect(await runClaude("x")).toMatchObject({ filesRead: [], subagents: ["helper"] });
  });

  it("stops early with the evidence and sums the tokens of the messages", async () => {
    session([said("a"), used("Agent", { subagent_type: "helper" }), said("never")]);
    const r = await runClaude("x", { stopWhen: (t) => t.subagents.includes("helper") });
    expect(r).toMatchObject({ subagents: ["helper"], noResult: undefined, metrics: { inputTokens: 110, outputTokens: 12, toolCallCount: 1 } });
  });
});

it("no time left in the job is no result, and no call is made", async () => {
  vi.stubEnv("EVAL_DEADLINE", String(Date.now() - 1));
  vi.resetModules();
  sdk.messages = [said("must not be read")];
  const late = await import("./run-claude.js");
  const lateChat = await import("./run-openrouter.js");
  expect((await late.runClaude("x")).noResult).toMatch(/time of the job/);
  expect((await lateChat.runOpenRouter("x")).noResult).toMatch(/time of the job/);
  const { timeLeft } = await import("../config.js");
  expect(timeLeft(500, Number(process.env.EVAL_DEADLINE) - 200)).toBe(200);
  vi.unstubAllEnvs();
});

describe("runOpenRouter", () => {
  const reply = (content: string | null, finish_reason = "stop") => ({ choices: [{ message: { content }, finish_reason }] });

  it.each([
    ["an exception", undefined, new Error("402 no credit"), /402/],
    ["no choices", { error: { message: "moderated" } }, undefined, /no choices: moderated/],
    ["an error inside the choice", reply("half", "error"), undefined, /provider error/],
    ["empty content", reply(null), undefined, /empty/],
  ])("has no result after %s", async (_n, value, error, reason) => {
    chat.reply = value;
    chat.error = error;
    expect((await runOpenRouter("x")).noResult).toMatch(reason);
  });

  it("returns a normal answer", async () => {
    chat.reply = reply("fine");
    chat.error = undefined;
    expect(await runOpenRouter("x")).toMatchObject({ text: "fine", noResult: undefined });
  });
});
