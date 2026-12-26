/* StatsTab over the real hooks and a mocked API (SPEC-06 AC-27 to AC-34, AC-40,
   AC-41, AC-45). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import agentMetrics from "../../../../../../../../messages/en/agentMetrics.json";
import agents from "../../../../../../../../messages/en/agents.json";
import runs from "../../../../../../../../messages/en/runs.json";
import { StatsTab } from "./StatsTab";

const nav = vi.hoisted(() => {
  const state = { query: "", listeners: new Set<() => void>() };
  const replace = vi.fn((url: string) => {
    state.query = url.split("?")[1] ?? "";
    state.listeners.forEach((l) => l());
  });
  return { state, replace };
});
vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePathname: () => "/agents/ag1",
    useRouter: () => ({ replace: nav.replace }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (l) => (nav.state.listeners.add(l), () => void nav.state.listeners.delete(l)),
          () => nav.state.query,
        ),
      ),
  };
});

type HistoryRun = AgentStats["history"][number];

function historyRun(i: number, over: Partial<HistoryRun> = {}): HistoryRun {
  return {
    run_id: `run-${i}`,
    started_at: new Date(2026, 11, 20, 12, 0).toISOString(),
    status: "done",
    duration_ms: 8000,
    cost_usd: 0.05,
    cost_estimated: false,
    pr_id: `pr-${i}`,
    pr_number: 400 + i,
    tokens_in: 1000,
    tokens_out: 500,
    findings_count: 1,
    source: "local",
    ...over,
  };
}

const PERIOD = {
  start: new Date(2026, 11, 13, 14, 30).toISOString(),
  end: new Date(2026, 11, 26, 14, 30).toISOString(),
};
const interval = (day: number, critical: number, warning: number, suggestion: number) => ({
  start: new Date(2026, 11, day).toISOString(),
  end: new Date(2026, 11, day + 1).toISOString(),
  runs: 1,
  critical,
  warning,
  suggestion,
});

function stats(over: Partial<AgentStats> = {}): AgentStats {
  return {
    agent_id: "ag1",
    agent_name: "Security",
    period: PERIOD,
    runs: 3,
    failed_runs: 1,
    total_cost_usd: 0.3,
    billed_cost_usd: 0.1,
    estimated_cost_usd: 0.2,
    runs_without_cost: 1,
    avg_cost_usd: 0.15,
    avg_duration_ms: 6200,
    accepted: 3,
    decisions: 4,
    accept_rate: 0.75,
    intervals: [interval(23, 1, 2, 3), interval(24, 0, 0, 0), interval(25, 4, 5, 6)],
    findings_by_category: [
      { category: "security", count: 14 },
      { category: "<img src=x>", count: 7 },
    ],
    skills: {
      runs_with_data: 2,
      items: [
        { id: "s2", name: "<b>leak-gate</b>", runs: 2, share: 1 },
        { id: "s1", name: "rubric", runs: 1, share: 0.5 },
      ],
    },
    history: [historyRun(1)],
    ...over,
  };
}

const api = { stats: stats(), trace: 200 as number, urls: [] as string[] };

const finding = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded secret",
  file: "a.ts",
  start_line: 1,
  end_line: 1,
  rationale: "why",
  suggestion: null,
};

const TRACE = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 401, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 1000, tokens_out: 500, findings: 1, grounding: "1/1 passed" },
  prompt_assembly: { system: "s", skills: null, memory: null, specs: null, user: "u" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

beforeEach(() => {
  Object.assign(api, { stats: stats(), trace: 200, urls: [] });
  nav.state.query = "tab=stats";
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname } = new URL(url);
    api.urls.push(pathname);
    if (pathname === "/agents/ag1/stats") return new Response(JSON.stringify(api.stats));
    if (pathname.endsWith("/trace")) return new Response(JSON.stringify(TRACE), { status: api.trace });
    // The reviews of a PR hold other runs too; only this run's findings belong to the drawer.
    return new Response(
      JSON.stringify([
        { run_id: "run-1", findings: [finding] },
        { run_id: "other", findings: [{ ...finding, id: "f2", title: "Another run's finding" }] },
      ]),
    );
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents, agentMetrics, runs }}>
        <StatsTab agentId="ag1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const card = (name: string) => screen.getByRole("group", { name });
const rowsOf = (name: RegExp | string) => within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);
const cellsOf = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);

describe("StatsTab", () => {
  it("shows the four cards, the skills, the severity per interval and the categories", async () => {
    renderTab();
    await screen.findByRole("group", { name: "Total runs" });

    expect(card("Total runs")).toHaveTextContent("3 1 failed");
    expect(within(card("Total runs")).getByRole("list", { name: /Runs per interval/ }).children).toHaveLength(3);
    expect(card("Avg cost / run")).toHaveTextContent("~$0.1500");
    expect(card("Avg cost / run")).toHaveTextContent("Total cost ~$0.3000");
    expect(card("Avg cost / run")).toHaveTextContent("Billed$0.1000");
    expect(card("Avg cost / run")).toHaveTextContent("Estimated~$0.2000");
    expect(card("Avg cost / run")).toHaveTextContent("Runs without a known cost1");
    expect(card("Avg cost / run")).toHaveAccessibleDescription(/made by DevDigest.*not checked against an invoice/);
    expect(screen.getByText(/not checked against an invoice/)).toBeVisible();
    expect(card("Avg duration")).toHaveTextContent("6.2s");
    expect(card("Accept rate")).toHaveTextContent("75% · 3 of 4");
    expect(card("Accept rate")).toHaveTextContent("small sample");

    const skills = within(screen.getByRole("list", { name: "Most-used skills" })).getAllByRole("listitem");
    expect(skills.map((s) => s.textContent)).toEqual(["<b>leak-gate</b>100%", "rubric50%"]);
    expect(screen.getByText("2 of 3 runs have this data")).toBeInTheDocument();

    expect(rowsOf(/Findings by severity/).map((r) => cellsOf(r))).toEqual([
      ["1", "2", "3"],
      ["0", "0", "0"],
      ["4", "5", "6"],
    ]);
    // The empty interval keeps its place in the chart.
    expect(screen.getAllByTestId("severity-bar")).toHaveLength(3);

    const categories = within(screen.getByRole("list", { name: "Findings by category" })).getAllByRole("listitem");
    expect(categories.map((c) => c.textContent)).toEqual(["security14", "<img src=x>7"]);
    expect(document.querySelector("img, b")).toBeNull();
  });

  it("says that skills are recorded for new runs only, and that there are no findings", async () => {
    api.stats = stats({
      intervals: [interval(23, 0, 0, 0)],
      findings_by_category: [],
      skills: { runs_with_data: 0, items: [] },
    });
    renderTab();
    expect(await screen.findByText("Skills are recorded only for new runs.")).toBeInTheDocument();
    expect(screen.getAllByText("No findings in this period")).toHaveLength(2);
    expect(screen.queryByRole("table", { name: /Findings by severity/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Findings by category" })).not.toBeInTheDocument();
  });

  it("says that findings of CI runs are missing from the severity and category cards", async () => {
    const note = "Findings of CI runs are not included.";
    // Only CI runs: the cards have nothing to draw, but there may be findings.
    api.stats = stats({
      intervals: [interval(23, 0, 0, 0)],
      findings_by_category: [],
      history: [historyRun(1, { source: "ci", findings_count: 7 })],
    });
    renderTab();
    expect(await screen.findAllByText(note)).toHaveLength(2);
    expect(screen.queryByText("No findings in this period")).not.toBeInTheDocument();
    cleanup();

    // Both kinds: the findings of the local runs are still drawn.
    api.stats = stats({ history: [historyRun(1), historyRun(2, { source: "ci" })] });
    renderTab();
    expect(await screen.findAllByText(note)).toHaveLength(2);
    expect(screen.getAllByTestId("severity-bar")).toHaveLength(3);
    expect(screen.getByRole("list", { name: "Findings by category" })).toBeInTheDocument();
    cleanup();

    api.stats = stats();
    renderTab();
    await screen.findByRole("group", { name: "Total runs" });
    expect(screen.queryByText(note)).not.toBeInTheDocument();
  });

  it("shows 20 runs at first and 20 more per click, without a further request", async () => {
      api.stats = stats({
      history: [
        historyRun(1, { status: "failed", tokens_in: null, tokens_out: null, cost_usd: null, source: "ci" }),
        historyRun(2, { status: "cancelled", tokens_in: null, tokens_out: null, pr_id: null, pr_number: null }),
        historyRun(3, { cost_estimated: true }),
        ...Array.from({ length: 42 }, (_, i) => historyRun(i + 4)),
      ],
    });
    renderTab();
    await screen.findByRole("table", { name: "Run history" });
    expect(rowsOf("Run history")).toHaveLength(20);
    const when = "Dec 20, 2026, 12:00 PM";
    expect(cellsOf(rowsOf("Run history")[0]!)).toEqual([when, "Failed", "#401", "—", "—", "1", "CI", "View trace"]);
    expect(cellsOf(rowsOf("Run history")[1]!)).toEqual([when, "Cancelled", "—", "—", "$0.0500", "1", "Local", "View trace"]);
    expect(cellsOf(rowsOf("Run history")[2]!)).toEqual([when, "Done", "#403", "1500", "~$0.0500", "1", "Local", "View trace"]);

    const before = api.urls.length;
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rowsOf("Run history")).toHaveLength(40);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(rowsOf("Run history")).toHaveLength(45);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(api.urls).toHaveLength(before);

    // Another period starts at 20 again, also one that was loaded before.
    fireEvent.click(screen.getByRole("button", { name: "1 day" }));
    await screen.findByRole("table", { name: "Run history" });
    expect(rowsOf("Run history")).toHaveLength(20);
    // Back to the cached period, so the table is not replaced by placeholders first.
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    fireEvent.click(screen.getByRole("button", { name: "30 days" }));
    expect(rowsOf("Run history")).toHaveLength(20);
  });

  it("View trace opens the drawer with the findings of that run only", async () => {
      renderTab();
    fireEvent.click(await screen.findByRole("button", { name: /View trace/ }));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText("Hardcoded secret")).toBeInTheDocument();
    expect(within(drawer).queryByText("Another run's finding")).not.toBeInTheDocument();
  });

  it("View trace of a run without a saved trace says so", async () => {
      api.trace = 404;
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: /View trace/ }));
    expect(await screen.findByText("This run has no saved trace.")).toBeInTheDocument();
  });

  it("without runs shows the message, and the period control still works", async () => {
      api.stats = stats({ runs: 0, failed_runs: 0, history: [] });
    renderTab();
    expect(await screen.findByText("No runs in this period")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Total runs" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1 day" }));
    expect(screen.getByRole("button", { name: "1 day" })).toHaveAttribute("aria-pressed", "true");
    expect(nav.state.query).toBe("tab=stats&period=1d");
  });
});
