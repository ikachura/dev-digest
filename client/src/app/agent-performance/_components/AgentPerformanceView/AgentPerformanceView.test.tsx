/* /agent-performance over the real hooks and a mocked API (SPEC-06 AC-12, AC-15 to
   AC-26, AC-38, AC-39, AC-42, AC-45). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { AgentPerf, AgentPerfGroup, AgentPerfRow, AgentRunMetrics } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import agentMetrics from "../../../../../messages/en/agentMetrics.json";
import agentPerformance from "../../../../../messages/en/agentPerformance.json";
import shell from "../../../../../messages/en/shell.json";
import { AgentPerformanceView } from "./AgentPerformanceView";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/agent-performance",
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const metrics = (over: Partial<AgentRunMetrics> = {}): AgentRunMetrics => ({
  runs: 0,
  failed_runs: 0,
  total_cost_usd: null,
  billed_cost_usd: null,
  estimated_cost_usd: null,
  runs_without_cost: 0,
  avg_cost_usd: null,
  avg_duration_ms: null,
  accepted: 0,
  decisions: 0,
  accept_rate: null,
  ...over,
});

const group = (over: Partial<AgentPerfGroup> = {}): AgentPerfGroup => ({
  ...metrics(),
  last_run_at: null,
  recent_runs: [],
  ...over,
});

const run = (id: string, status: "done" | "failed", cost: number | null) => ({
  run_id: id,
  started_at: "2026-12-20T12:00:00.000Z",
  status,
  duration_ms: status === "done" ? 8200 : null,
  cost_usd: cost,
  cost_estimated: cost !== null,
});

const EVIL = "<img src=x onerror=alert(1)>";
const agent = (id: string, name: string, over: Partial<AgentPerfGroup>): AgentPerfRow => ({
  ...group(over),
  agent_id: id,
  agent_name: name,
});

const DATA: AgentPerf = {
  period: { start: "2026-11-26T12:00:00.000Z", end: "2026-12-26T12:00:00.000Z" },
  has_finished_runs: true,
  summary: metrics({
    runs: 12,
    failed_runs: 1,
    total_cost_usd: 0.6,
    billed_cost_usd: 0.4,
    estimated_cost_usd: 0.2,
    runs_without_cost: 1,
    accepted: 9,
    decisions: 13,
    accept_rate: 9 / 13,
  }),
  most_active_agent_id: "a1",
  intervals: [],
  agents: [
    agent("a2", EVIL, {
      runs: 2,
      total_cost_usd: 0.1,
      billed_cost_usd: 0.1,
      avg_cost_usd: 0.05,
      accepted: 4,
      decisions: 4,
      accept_rate: 1,
      last_run_at: "2026-12-21T12:00:00.000Z",
      recent_runs: [run("r9", "done", null)],
    }),
    agent("a1", "Security", {
      runs: 7,
      failed_runs: 1,
      total_cost_usd: 0.3,
      estimated_cost_usd: 0.2,
      avg_cost_usd: 0.05,
      avg_duration_ms: 65_000,
      accepted: 5,
      decisions: 9,
      accept_rate: 5 / 9,
      last_run_at: "2026-12-20T12:00:00.000Z",
      recent_runs: [run("r1", "done", 0.01), run("r2", "failed", null)],
    }),
    agent("a3", "Idle (disabled)", {}),
  ],
  deleted_agents: group({ runs: 3, total_cost_usd: 0.2, billed_cost_usd: 0.2, recent_runs: [run("r5", "done", 0.2)] }),
  cost_by_model: [
    { provider: "openrouter", model: "gpt-x", runs: 9, total_cost_usd: 0.6, estimated_cost_usd: 0.2 },
    { provider: null, model: null, runs: 3, total_cost_usd: null, estimated_cost_usd: null },
  ],
};

let answer: AgentPerf;
const calls: string[] = [];

beforeEach(() => {
  answer = DATA;
  nav.query = "";
  calls.length = 0;
  vi.stubGlobal("fetch", async (url: string) => {
    const path = new URL(url).pathname;
    calls.push(path);
    const body =
      path === "/agents/performance" ? answer : path === "/repos" ? [{ id: "r1", full_name: "acme/api" }] : [];
    return new Response(JSON.stringify(body));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agentMetrics, agentPerformance, shell }}>
        <RepoProvider>
          <AgentPerformanceView />
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const card = (name: string) => screen.getByRole("group", { name });
const rowNames = () =>
  within(screen.getByRole("table", { name: "Agents" }))
    .getAllByRole("rowheader")
    .map((cell) => cell.textContent);
const rowOf = (name: string) => screen.getByRole("rowheader", { name: new RegExp(name) }).closest("tr")!;

describe("Agent Performance screen", () => {
  it("shows the totals, the table and the cost lists, and sorts and expands without a request", async () => {
    nav.query = "period=custom&from=2026-12-01&to=2026-12-20";
    open();
    await screen.findByRole("table", { name: "Agents" });

    expect(card("Total runs")).toHaveTextContent("12 1 failed");
    expect(card("Total cost")).toHaveTextContent("~$0.6000");
    expect(card("Total cost")).toHaveTextContent("Runs without a known cost1");
    expect(card("Total cost")).toHaveAccessibleDescription(/made by DevDigest.*not checked against an invoice/);
    expect(screen.getByText(/not checked against an invoice/)).toBeVisible();
    expect(card("Avg accept rate")).toHaveTextContent("69% · 9 of 13");
    expect(card("Most-active agent")).toHaveTextContent("Security7 runs 1 failed56% · 5 of 9");

    // Enough decisions first, although the small sample has the higher rate.
    expect(rowNames()).toEqual(["Security", EVIL, "Idle (disabled)No runs in this period", "Deleted agents"]);
    expect(rowOf("onerror")).toHaveTextContent("small sample");
    expect(document.querySelector("img")).toBeNull();

    const idle = within(rowOf("Idle"));
    expect(idle.getAllByRole("cell").map((c) => c.textContent)).toEqual(["0", "—", "—", "—", "—", "View"]);
    expect(idle.queryByRole("button")).not.toBeInTheDocument();

    const link = "/agents/a1?tab=stats&period=custom&from=2026-12-01&to=2026-12-20";
    expect(screen.getByRole("link", { name: "Security" })).toHaveAttribute("href", link);
    expect(screen.getByRole("link", { name: "View Security" })).toHaveAttribute("href", link);
    expect(within(rowOf("Deleted agents")).queryByRole("link")).not.toBeInTheDocument();

    const sent = calls.length;
    const header = (name: string) => screen.getByRole("columnheader", { name });
    expect(header("Accept rate")).toHaveAttribute("aria-sort", "descending");
    fireEvent.click(screen.getByRole("button", { name: "Runs" }));
    expect(header("Runs")).toHaveAttribute("aria-sort", "descending");
    expect(header("Accept rate")).not.toHaveAttribute("aria-sort");
    fireEvent.click(screen.getByRole("button", { name: "Runs" }));
    expect(header("Runs")).toHaveAttribute("aria-sort", "ascending");
    expect(rowNames()).toEqual(["Idle (disabled)No runs in this period", EVIL, "Security", "Deleted agents"]);

    const expand = screen.getByRole("button", { name: "Last runs of Security" });
    expect(expand).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expand);
    expect(expand).toHaveAttribute("aria-expanded", "true");
    const [done, failed] = within(screen.getByRole("list", { name: "Last 2 runs" })).getAllByRole("listitem");
    expect(done).toHaveTextContent(/Dec 20, 2026.*Done8\.2s~\$0\.0100/);
    expect(failed).toHaveTextContent(/Failed——/);
    fireEvent.click(screen.getByRole("button", { name: "Last runs of Deleted agents" }));
    expect(screen.getByRole("list", { name: "Last run" })).toHaveTextContent("$0.2000");
    expect(calls.length).toBe(sent);

    const byAgent = within(screen.getByRole("list", { name: "Cost by agent" })).getAllByRole("listitem");
    expect(byAgent.map((i) => i.textContent)).toEqual([`${EVIL}$0.1000`, "Security~$0.3000", "Deleted agents$0.2000"]);
    const byModel = within(screen.getByRole("list", { name: "Cost by model" })).getAllByRole("listitem");
    expect(byModel.map((i) => i.textContent)).toEqual(["openrouter · gpt-x~$0.6000", "Unknown model—"]);
    expect(calls).not.toContain("/repos/r1/pulls");
  });

  it('shows "—" for the most-active agent when only deleted agents have runs', async () => {
    answer = { ...DATA, most_active_agent_id: null, agents: [] };
    open();
    await screen.findByRole("table", { name: "Agents" });
    expect(card("Most-active agent")).toHaveTextContent("Most-active agent—");
  });

  it.each([
    ["No finished agent runs yet", /click Run Review/, false],
    ["No runs in this period", "Choose another period above.", true],
  ])('empty state "%s": no cards, table or charts, the period still works', async (title, body, hasRuns) => {
    answer = { ...DATA, has_finished_runs: hasRuns, summary: metrics(), agents: [], deleted_agents: null };
    open();
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(body)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Total runs" })).not.toBeInTheDocument();
    expect(screen.queryByText("Cost breakdown")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 day" }));
    expect(nav.replace).toHaveBeenCalledWith("/agent-performance?period=1d", { scroll: false });
  });
});
