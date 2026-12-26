import { readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AGENTS_DIR, REPO_ROOT } from "../artifacts/paths.js";
import { readOnlyTools } from "../artifacts/load.js";
import { DISALLOWED_TOOLS } from "../config.js";

/** The model under test can read, but not act: no commands, no writes, no web, no MCP. */

const seen = vi.hoisted(() => [] as Record<string, any>[]);
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: ({ options }: { options: Record<string, any> }) => {
    seen.push(options);
    return (async function* () {
      yield { type: "result", subtype: "success", result: '{"results":[{"n":1,"passed":false}]}', num_turns: 1, duration_ms: 1, usage: {} };
    })();
  },
}));

const { agentTask, skillTask, workflowTask } = await import("../tasks.js");
const { llmJudge } = await import("../scoring/llm-judge.js");

const agents = readdirSync(AGENTS_DIR).filter((f) => f.endsWith(".md") && f !== "README.md").map((f) => f.replace(".md", ""));
const ways: [string, () => Promise<unknown>][] = [
  ["a skill", () => skillTask("hi", "onion-architecture")],
  ["the workflow", () => workflowTask("hi")],
  ["the judge", () => llmJudge("answer", ["practice"])],
  ...agents.map((a): [string, () => Promise<unknown>] => [`the agent ${a}`, () => agentTask("hi", a)]),
];

describe("sandbox of a run", () => {
  it.each(ways)("%s has no tool that acts", async (_name, run) => {
    seen.length = 0;
    await run();
    const o = seen[0];
    const available = [...o.tools, ...o.allowedTools] as string[];
    expect(available.filter((t) => !["Read", "Grep", "Glob", "Skill", "Task", "Agent"].includes(t))).toEqual([]);
    expect(o.allowedTools).toEqual(o.tools);
    expect(o.disallowedTools).toEqual([...DISALLOWED_TOOLS]);
    expect(o.permissionMode).toBe("dontAsk");
    expect(o.strictMcpConfig).toBe(true);
    expect(o.settings).toEqual({
      permissions: {
        deny: [
          `Read(/${REPO_ROOT}/evals/**)`,
          `Read(/${REPO_ROOT}/specs/SPEC-10*)`,
          `Read(/${REPO_ROOT}/my-learning/**)`,
          "Read(~/.devdigest/**)",
          "Read(//proc/**)",
        ],
        blockReadsOutsideWorkingDirectories: true,
      },
      disableAllHooks: true,
      disableSkillShellExecution: true,
    });
  });

  it("gives an agent only declared tools of the fixed list", () => {
    const agent = (tools: string) => `---\nname: x\ntools: ${tools}\n---\nBody\ntools: Bash`;
    expect(readOnlyTools(agent("Read, Monitor, mcp__devdigest__run_agent_on_pr, Whatever, Bash"))).toEqual(["Read"]);
    expect(readOnlyTools(agent("[Grep, WebFetch]"))).toEqual(["Grep"]);
    expect(readOnlyTools(agent("*"))).toEqual(["Read", "Grep", "Glob", "Skill"]);
    expect(readOnlyTools("no frontmatter\ntools: Read")).toEqual([]);
  });
});

describe("scrubSecrets", () => {
  it("drops credentials but keeps the SDK's own auth and ordinary vars", async () => {
    const { scrubSecrets } = await import("./env.js");
    const kept = { PATH: "/bin", HOME: "/home/x", CLAUDE_CODE_OAUTH_TOKEN: "oauth", ANTHROPIC_API_KEY: "ak" };
    expect(scrubSecrets({ ...kept, OPENROUTER_API_KEY: "a", GITHUB_TOKEN: "b", DB_PASSWORD: "c", github_pat: "d" })).toEqual(kept);
  });
});
