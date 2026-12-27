/* The results page of a multi-agent run (SPEC-08). The address, `fetch`, `EventSource`
   and the clock are fakes; the hooks, the parts of the page and the drawer are real. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { AgentColumn, FindingGroup, FindingRecord, MultiAgentRun, RunTrace } from "@devdigest/shared";
import agentMetrics from "../../../../../../../../messages/en/agentMetrics.json";
import common from "../../../../../../../../messages/en/common.json";
import evalCase from "../../../../../../../../messages/en/evalCase.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import runs from "../../../../../../../../messages/en/runs.json";
import shell from "../../../../../../../../messages/en/shell.json";
import { RepoProvider } from "@/lib/repo-context";
import MultiAgentRunPage from "../../page";

const PATH = "/repos/repo1/multi-agent/m1";

/** The page address: `replace` changes it and draws the page again; `push` only records. */
const nav = vi.hoisted(() => {
  let query = "";
  const listeners = new Set<() => void>();
  const go = (href: string) => {
    query = href.split("?")[1] ?? "";
    listeners.forEach((l) => l());
  };
  return {
    go,
    replace: vi.fn(go),
    push: vi.fn(),
    query: () => query,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const router = { replace: nav.replace, push: nav.push, prefetch: vi.fn(), back: vi.fn() };
  return {
    useParams: () => ({ repoId: "repo1", runId: "m1" }),
    usePathname: () => "/repos/repo1/multi-agent/m1",
    useRouter: () => router,
    useSearchParams: () => {
      const query = useSyncExternalStore(nav.subscribe, nav.query);
      return useMemo(() => new URLSearchParams(query), [query]);
    },
  };
});

const finding = (id: string, over: Partial<FindingRecord> = {}): FindingRecord => ({
  id,
  severity: "WARNING",
  category: "bug",
  title: `Title ${id}`,
  file: "src/a.ts",
  start_line: 5,
  end_line: 9,
  rationale: `Reason ${id}`,
  suggestion: `Fix ${id}`,
  confidence: 0.81,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "rev",
  accepted_at: null,
  dismissed_at: null,
  ...over,
});
const column = (run_id: string, over: Partial<AgentColumn> = {}): AgentColumn => ({
  run_id,
  agent_id: `agent-${run_id}`,
  agent_name: run_id,
  status: "done",
  error: null,
  score: 64,
  summary: `Summary of ${run_id}`,
  duration_ms: 7400,
  cost_usd: 0.05,
  cost_estimated: false,
  findings: [],
  ...over,
});
const unfinished = (run_id: string, status: "running" | "failed" | "cancelled", over: Partial<AgentColumn> = {}) =>
  column(run_id, { status, score: null, summary: null, duration_ms: null, cost_usd: null, ...over });

const KEY = finding("key", { severity: "CRITICAL", category: "security", title: "Key in commit" });
const LIMIT = finding("limit", { title: "Limit is missing", file: "src/b.ts", start_line: 12, end_line: 12 });
const NAMING = finding("naming", { severity: "SUGGESTION", title: "Name the limit", file: "src/b.ts", start_line: 12, end_line: 12 });
const ALPHA = column("Alpha", { score: 38, findings: [KEY, LIMIT] });
const BETA = column("Beta", { findings: [NAMING] });
const GROUPS: FindingGroup[] = [
  {
    file: "src/b.ts",
    start_line: 12,
    end_line: 12,
    title: "Limit is missing",
    severity: "WARNING",
    is_conflict: true,
    takes: [
      { run_id: "Alpha", severity: "WARNING", finding_ids: ["limit"] },
      { run_id: "Beta", severity: "SUGGESTION", finding_ids: ["naming"] },
    ],
  },
  {
    file: "src/a.ts",
    start_line: 5,
    end_line: 9,
    title: "Key in commit",
    severity: "CRITICAL",
    is_conflict: true,
    takes: [
      { run_id: "Alpha", severity: "CRITICAL", finding_ids: ["key"] },
      { run_id: "Beta", severity: null, finding_ids: [] },
    ],
  },
];
const run = (columns: AgentColumn[], over: Partial<MultiAgentRun> = {}): MultiAgentRun => ({
  id: "m1",
  repo_id: "repo1",
  pr_id: "pr1",
  pr_number: 482,
  pr_title: "Add rate limiting",
  ran_at: "2026-12-26T10:00:00Z",
  columns,
  groups: [],
  total_duration_ms: 8200,
  total_cost_usd: 0.2,
  total_cost_estimated: false,
  runs_without_cost: 0,
  commit_sha: "abc1234def",
  pr_changed: false,
  ...over,
});
const DONE = run([ALPHA, BETA], { groups: GROUPS });
const TRACE: RunTrace = {
  config: { agent: "Alpha", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: null, memory: null, specs: null, user: "Review" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

const RUN_API = "/multi-agent-runs/m1";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const problem = (status: number) => json({ error: { code: "x", message: "x" } }, status);
let answers: Record<string, () => Response | Promise<Response>>;
let calls: string[];
let sources: { url: string; close: ReturnType<typeof vi.fn> }[];
let qc: QueryClient;

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const answer = (body: MultiAgentRun) => (answers[RUN_API] = () => json(body));
const count = (path: string) => calls.filter((c) => c === `GET ${path}`).length;
const region = (name: string) => within(screen.getByRole("region", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const block = () => screen.getByRole("region", { name: "Where agents disagree" });

async function open(query = "") {
  nav.go(`${PATH}${query}`);
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agentMetrics, common, evalCase, prReview, runs, shell }}>
        <RepoProvider>
          <MultiAgentRunPage />
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await wait(0);
}

beforeEach(() => {
  vi.useFakeTimers();
  nav.replace.mockClear();
  nav.push.mockClear();
  calls = [];
  sources = [];
  answers = { "/repos": () => json([{ id: "repo1", full_name: "acme/api", clone_path: null }]) };
  qc = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url);
      calls.push(`${init?.method ?? "GET"} ${pathname}`);
      return answers[pathname]?.() ?? problem(404);
    }),
  );
  vi.stubGlobal(
    "EventSource",
    class {
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror = null;
      close = vi.fn();
      addEventListener = vi.fn();
      constructor(readonly url: string) {
        sources.push(this);
      }
    },
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  qc.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("header", () => {
  it("shows the PR, the numbers and the commit, and opens Configure with this run's choice", async () => {
    answer(
      run([ALPHA, BETA, column("Gone", { agent_id: null, agent_name: null })], {
        total_cost_estimated: true,
        runs_without_cost: 2,
        pr_changed: true,
      }),
    );
    await open();
    const header = within(screen.getByRole("heading", { level: 1 }).closest("header")!);
    expect(header.getByRole("link", { name: "#482 Add rate limiting" })).toHaveAttribute("href", "/repos/repo1/pulls/482");
    expect(header.getByText("3 agents · parallel")).toBeInTheDocument();
    expect(header.getByText(/8\.2s total/)).toHaveTextContent("8.2s total · ~$0.2000 · 2 runs without a known cost");
    expect(header.getByText("The cost of the PR intent is not included.")).toBeInTheDocument();
    expect(header.getByText("Reviewed commit abc1234")).toBeInTheDocument();
    expect(header.getByText("The PR has changed since this run.")).toBeInTheDocument();

    fireEvent.click(button("Configure run"));
    expect(nav.push).toHaveBeenCalledWith("/repos/repo1/multi-agent/configure?pr=pr1&agents=agent-Alpha,agent-Beta");
  });

  it("says what is unknown, and nothing about the commit while an agent runs", async () => {
    answer(run([ALPHA], { total_duration_ms: null, total_cost_usd: null, commit_sha: null }));
    await open();
    expect(screen.getByText(/— total/)).toHaveTextContent("— total · —");
    expect(screen.getByText("The reviewed commit is unknown.")).toBeInTheDocument();
    expect(screen.queryByText(/has changed/)).not.toBeInTheDocument();

    cleanup();
    qc.clear();
    answer(run([ALPHA, unfinished("Beta", "running")], { pr_changed: true }));
    await open();
    expect(screen.queryByText(/Reviewed commit|reviewed commit|has changed/)).not.toBeInTheDocument();
  });
});

describe("columns", () => {
  it("shows every agent run with its status, numbers and findings; foreign texts stay text", async () => {
    answer(
      run([
        column("Alpha", { score: 38, cost_estimated: true, findings: [KEY, finding("x", { title: "<img src=x> bad", start_line: 9, end_line: 5 })] }),
        unfinished("Beta", "failed", { error: "<b>429</b> from the model" }),
        unfinished("Delta", "failed"),
        unfinished("Epsilon", "cancelled", { error: "Cancelled by user" }),
        unfinished("Zeta", "running"),
        column("Gone", { agent_id: null, agent_name: null }),
      ]),
    );
    await open();
    const alpha = region("Alpha");
    expect(alpha.getByText("Done")).toBeInTheDocument();
    expect(alpha.getByText("38")).toBeInTheDocument();
    expect(alpha.getByText(/7\.4s/)).toHaveTextContent("7.4s · ~$0.0500");
    expect(alpha.getByText("2 findings")).toBeInTheDocument();
    expect(alpha.getByRole("button", { name: /Critical.*Key in commit.*src\/a\.ts:5-9/ })).toBeInTheDocument();
    expect(alpha.getByText("<img src=x> bad").nextSibling).toHaveTextContent("src/a.ts:5-9");
    expect(alpha.getByRole("button", { name: "View trace" })).toBeInTheDocument();
    expect(region("Beta").getByText("Failed")).toBeInTheDocument();
    expect(region("Beta").getByText("<b>429</b> from the model")).toBeInTheDocument();
    expect(region("Delta").getByText("no reason was saved")).toBeInTheDocument();
    expect(region("Epsilon").getByText("Cancelled")).toBeInTheDocument();
    expect(region("Epsilon").queryByText(/finding/)).not.toBeInTheDocument();
    expect(region("Zeta").getByText("Running")).toBeInTheDocument();
    expect(region("Deleted agent").getByText("No findings.")).toBeInTheDocument();
  });

  it("follows the running agents by itself, names a changed status and refreshes the data of the PR", async () => {
    const prData = [["reviews", "pr1"], ["pr-runs", "pr1"], ["pr-active-runs", "pr1"], ["smart-diff", "pr1"], ["pull-intent", "pr1"], ["pulls", "repo1"]];
    for (const key of prData) qc.setQueryData(key, []);
    const old = () => prData.filter((key) => qc.getQueryState(key)?.isInvalidated).length;
    answer(run([ALPHA, unfinished("Beta", "running")]));
    await open();
    const live = screen.getByText("Alpha: Done, Beta: Running");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(within(block()).getByText("The comparison follows when all agents end.")).toBeInTheDocument();
    await wait(2100);
    expect(count(RUN_API)).toBe(2);
    expect(old()).toBe(0);

    answer(DONE);
    await wait(2100);
    expect(live).toHaveTextContent("Alpha: Done, Beta: Done");
    expect(region("Beta").getByText("Name the limit")).toBeInTheDocument();
    expect(old()).toBe(prData.length);
    await wait(20_000);
    expect(count(RUN_API)).toBe(3);
  });
});

describe("tabs", () => {
  it("a click on a finding opens it there; a decision is sent and shown in both views", async () => {
    answer(DONE);
    answers["/findings/limit/dismiss"] = () => json({ finding: LIMIT });
    await open();
    fireEvent.click(region("Alpha").getByRole("button", { name: /Limit is missing/ }));
    expect(nav.query()).toBe("view=tabs&agent=Alpha");
    expect(button("Tabs")).toHaveAttribute("aria-pressed", "true");
    const opened = button("Limit is missing");
    expect(opened).toHaveAttribute("aria-expanded", "true");
    expect(opened).toHaveFocus();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(button("Key in commit")).toHaveAttribute("aria-expanded", "false");

    const alpha = region("Alpha");
    expect(alpha.getByText("Summary of Alpha")).toBeInTheDocument();
    expect(alpha.getByText("38")).toBeInTheDocument();
    expect(alpha.getByText(/7\.4s/)).toHaveTextContent("7.4s · $0.0500");
    expect(alpha.getByRole("button", { name: "View trace" })).toBeInTheDocument();
    for (const text of ["bug", "Reason limit", "Fix limit"]) expect(alpha.getByText(text)).toBeInTheDocument();
    expect(alpha.getAllByText(/81%/)).toHaveLength(2);
    expect(alpha.getByRole("link", { name: "src/b.ts:12" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/blob/abc1234def/src/b.ts#L12",
    );

    const dismissed = { ...LIMIT, dismissed_at: "2026-12-26T11:00:00Z" };
    answer({ ...DONE, columns: [{ ...ALPHA, findings: [KEY, dismissed] }, BETA] });
    fireEvent.click(alpha.getByRole("button", { name: "Dismiss" }));
    await wait(0);
    expect(calls).toContain("POST /findings/limit/dismiss");
    expect(alpha.getByText("dismissed")).toBeInTheDocument();
    // The group keeps the finding and its severity (AC-29).
    const take = within(within(block()).getByRole("article", { name: "Limit is missing" })).getAllByRole("listitem")[0]!;
    expect(take).toHaveTextContent(/Alpha.*Warning.*Limit is missing.*dismissed/);

    answers["/findings/key/accept"] = () => json({ finding: KEY });
    answer({ ...DONE, columns: [{ ...ALPHA, findings: [{ ...KEY, accepted_at: "2026-12-26T11:00:00Z" }, dismissed] }, BETA] });
    fireEvent.click(button("Key in commit"));
    fireEvent.click(alpha.getAllByRole("button", { name: "Accept" })[0]!);
    await wait(0);
    expect(calls).toContain("POST /findings/key/accept");
    fireEvent.click(button("Columns"));
    expect(nav.query()).toBe("view=columns");
    expect(region("Alpha").getByRole("button", { name: /Key in commit/ })).toHaveTextContent("accepted");
    expect(region("Alpha").getByRole("button", { name: /Limit is missing/ })).toHaveTextContent("dismissed");
  });

  it("SPEC-11 AC-1, AC-2: a decided finding can be turned into an eval case, one in the set opens its case", async () => {
    const draft = {
      finding_id: "limit",
      case_id: null,
      agent_id: "agent-Alpha",
      decision: "dismissed",
      diff_missing: true,
      name: "Limit is missing",
      input_diff: "",
      input_meta: { title: null, description: null },
      expected_output: [],
    };
    answer(run([{ ...ALPHA, findings: [KEY, { ...LIMIT, dismissed_at: "2026-12-26T11:00:00Z" }] }]));
    answers["/findings/limit/eval-draft"] = () => json(draft);
    answers["/pulls/pr1/eval-cases"] = () => json([{ finding_id: "key", case_id: "c1" }]);
    answers["/eval-cases/c1"] = () => json({ case: { ...draft, id: "c1", name: "Saved case", notes: null }, last_result: null });
    await open("?view=tabs");
    fireEvent.click(button("Limit is missing"));
    fireEvent.click(button("Turn into eval case"));
    await wait(0);
    const form = () => within(screen.getByRole("dialog"));
    expect(form().getByLabelText("Name")).toHaveValue("Limit is missing");
    fireEvent.click(form().getByRole("button", { name: "Cancel" }));

    fireEvent.click(button("In eval set"));
    await wait(0);
    expect(form().getByLabelText("Name")).toHaveValue("Saved case");
    expect(calls.filter((c) => !c.startsWith("GET"))).toEqual([]);
  });

  it("the address holds the view and the agent, with a default for unknown ones", async () => {
    answer(run([ALPHA, BETA, unfinished("Gamma", "failed", { error: "Boom" })], { commit_sha: null }));
    await open("?view=tabs&agent=Beta");
    expect(screen.getByText("Summary of Beta")).toBeInTheDocument();
    // Without a saved commit a finding does not link to other lines on GitHub.
    expect(screen.queryByRole("link", { name: "src/b.ts:12" })).not.toBeInTheDocument();
    const tabs = within(screen.getByRole("group", { name: "Agents" }));
    fireEvent.click(tabs.getByRole("button", { name: "Gamma · Failed" }));
    expect(nav.query()).toBe("view=tabs&agent=Gamma");
    expect(region("Gamma").getByText("Boom")).toBeInTheDocument();

    act(() => nav.go(`${PATH}?view=tabs&agent=nobody`));
    expect(screen.getByText("Summary of Alpha")).toBeInTheDocument();
    act(() => nav.go(`${PATH}?view=cards&agent=Beta`));
    expect(button("Columns")).toHaveAttribute("aria-pressed", "true");
    expect(region("Gamma").getByText("Boom")).toBeInTheDocument();
  });
});

describe("where agents disagree", () => {
  it("shows all groups with every finished agent, and only the conflicts on demand", async () => {
    const both = finding("both", { title: "Also here" });
    const agreed: FindingGroup = {
      ...GROUPS[1]!,
      title: "Both saw it",
      is_conflict: false,
      takes: [
        { run_id: "Alpha", severity: "WARNING", finding_ids: ["both", "again"] },
        { run_id: "Beta", severity: "WARNING", finding_ids: ["beta"] },
      ],
    };
    const alpha = { ...ALPHA, findings: [KEY, LIMIT, both, finding("again", { title: "Once more" })] };
    const beta = { ...BETA, findings: [NAMING, finding("beta", { title: "Beta saw it" })] };
    const columns = [alpha, beta, unfinished("Gamma", "failed"), unfinished("Zeta", "cancelled")];
    answer(run(columns, { groups: [agreed, ...GROUPS] }));
    await open();
    const root = within(block());
    expect(root.getAllByRole("article").map((a) => a.getAttribute("aria-label"))).toEqual([
      "Both saw it",
      "Limit is missing",
      "Key in commit",
    ]);
    expect(root.getByText("2 agents are left out because they did not finish.")).toBeInTheDocument();
    const takes = (name: string) => within(root.getByRole("article", { name })).getAllByRole("listitem");
    expect(takes("Both saw it")[0]).toHaveTextContent(/Alpha.*Warning.*Also here.*Once more/);
    expect(takes("Key in commit").map((el) => el.textContent)).toEqual(["AlphaCriticalKey in commit", "Betadid not flag"]);
    expect(root.getByRole("article", { name: "Key in commit" })).toHaveTextContent("src/a.ts:5-9");

    const only = root.getByRole("switch", { name: "Show only conflicts" });
    expect(only).toHaveAttribute("aria-checked", "false");
    fireEvent.click(only);
    expect(root.getAllByRole("article")).toHaveLength(2);
    expect(root.queryByRole("article", { name: "Both saw it" })).not.toBeInTheDocument();

    cleanup();
    qc.clear();
    answer(run([alpha, beta], { groups: [agreed] }));
    await open("?view=tabs");
    fireEvent.click(screen.getByRole("switch", { name: "Show only conflicts" }));
    expect(within(block()).getByText(/the agents agree/)).toBeInTheDocument();
    expect(within(block()).queryByText(/left out/)).not.toBeInTheDocument();
  });

  it.each([
    // The server sends groups with one finished agent too.
    ["one finished agent", [ALPHA, unfinished("Beta", "failed")], GROUPS.slice(1), /nothing to compare/, true],
    ["no findings", [column("Alpha"), column("Beta")], [], /No agent found a problem/, false],
    ["a running agent", [ALPHA, BETA, unfinished("Gamma", "running")], [], /comparison follows/, false],
  ])("%s: says why there is no comparison", async (_name, columns, groups, text, someLeftOut) => {
    answer(run(columns, { groups }));
    await open();
    expect(within(block()).getByText(text)).toBeInTheDocument();
    expect(within(block()).queryByRole("article")).not.toBeInTheDocument();
    expect(within(block()).queryByRole("switch")).not.toBeInTheDocument();
    expect(!!within(block()).queryByText("1 agent is left out because it did not finish.")).toBe(someLeftOut);
  });
});

it("View trace opens one live stream while the agent runs and the saved trace after its end", async () => {
  answers["/runs/Beta/trace"] = () => json(TRACE);
  answers["/runs/Alpha/trace"] = () => json(TRACE);
  answer(run([ALPHA, unfinished("Beta", "running")]));
  await open();
  expect(sources).toHaveLength(0);
  fireEvent.click(region("Beta").getByRole("button", { name: "View trace" }));
  const drawer = within(screen.getByRole("dialog", { name: /Beta/ }));
  expect(drawer.getByText("PR #482 · running")).toBeInTheDocument();
  await wait(1100);
  expect(sources.map((es) => new URL(es.url).pathname)).toEqual(["/runs/Beta/events"]);
  expect(count("/runs/Beta/trace")).toBe(0);

  answer(DONE);
  await wait(1100);
  expect(drawer.getByText("PR #482 · completed")).toBeInTheDocument();
  expect(sources[0]!.close).toHaveBeenCalled();
  expect(count("/runs/Beta/trace")).toBe(1);
  fireEvent.click(drawer.getByRole("button", { name: "trace" }));
  expect(drawer.getByText("2/2 passed")).toBeInTheDocument();

  fireEvent.click(drawer.getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

  answer(run([ALPHA, unfinished("Gamma", "running")]));
  await act(() => qc.refetchQueries({ queryKey: ["multi-agent"] }));
  await wait(0);
  fireEvent.click(region("Gamma").getByRole("button", { name: "View trace" }));
  expect(sources).toHaveLength(2);
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
  expect(sources[1]!.close).toHaveBeenCalled();
});

describe("states", () => {
  it("loads with placeholders without numbers; a failed first load can be repeated", async () => {
    answers[RUN_API] = () => new Promise<Response>(() => {});
    await open();
    expect(screen.getByRole("main")).toHaveTextContent("Loading the results…");
    expect(screen.getByRole("main").textContent).not.toMatch(/\d/);

    cleanup();
    qc.clear();
    answers[RUN_API] = () => problem(500);
    await open();
    await wait(1100);
    expect(screen.getByRole("alert")).toHaveTextContent("The results could not be loaded");
    answer(DONE);
    fireEvent.click(button("Retry"));
    await wait(0);
    expect(region("Alpha").getByText("Key in commit")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the shown results when a later read fails, but not when the run is gone", async () => {
    answer(run([ALPHA, unfinished("Beta", "running")]));
    await open();
    answers[RUN_API] = () => problem(500);
    await wait(4100);
    expect(screen.getByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(region("Alpha").getByText("Key in commit")).toBeInTheDocument();

    answers[RUN_API] = () => problem(404);
    await wait(4100);
    expect(screen.getByText("Multi-agent run not found")).toBeInTheDocument();
    expect(screen.queryByText("Key in commit")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Configure a new run" })).toHaveAttribute(
      "href",
      "/repos/repo1/multi-agent/configure",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["a run of another repository", () => json({ ...DONE, repo_id: "repo2" })],
    ["an address that is not an id", () => problem(422)],
  ])("%s is not found", async (_name, response) => {
    answers[RUN_API] = response;
    await open();
    await wait(1100);
    expect(screen.getByText("Multi-agent run not found")).toBeInTheDocument();
    expect(screen.queryByText("Key in commit")).not.toBeInTheDocument();
  });
});
