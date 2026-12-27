/* /eval over the real hooks and a mocked API (SPEC-11 AC-22, AC-34, AC-35, AC-47, AC-48,
   AC-74). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { EvalDashboard } from "@devdigest/shared";
import { agent, day, run } from "@/components/eval-runs/test-fixtures";
import { fakeApi, renderPage } from "../../test-app";
import { EvalDashboardView } from "./EvalDashboardView";

vi.mock("next/navigation", () => ({
  usePathname: () => "/eval",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Row = EvalDashboard["agents"][number];
const row = (id: string, name: string, over: Partial<Row> = {}): Row => ({
  agent: { ...agent, id, name },
  cases_total: 10,
  estimate: { avg_trial_cost_usd: 0.001, estimated: true },
  latest_done: null,
  newest: null,
  recall: [],
  ...over,
});

const done = run({ id: "r1", agent_version: 6, ran_at: day(2) });
const failed = run({ id: "r2", status: "failed", reason: "internal_error", score: null, ran_at: day(3) });

const DATA: EvalDashboard = {
  agents: [
    row("a1", "General Reviewer", { latest_done: done, newest: failed, recall: [0.5, 0.8333] }),
    row("a2", "Security", { cases_total: 4, estimate: { avg_trial_cost_usd: null, estimated: false } }),
    row("a3", "Empty", { cases_total: 0 }),
    row("a5", "Stopped", { cases_total: 1, newest: failed, agent: { ...agent, id: "a5", name: "Stopped", enabled: false } }),
    row("a4", "Off", { agent: { ...agent, id: "a4", name: "Off", enabled: false } }),
  ],
  runs: [failed, done],
  has_more: false,
};

/** The eval hooks try a failed read once more, after a second. */
const SLOW = { timeout: 3000 };

let api: ReturnType<typeof fakeApi>;
let data: EvalDashboard;

beforeEach(() => {
  data = DATA;
  api = fakeApi();
  api.routes["GET /eval/dashboard"] = () => ({ body: data });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const rowOf = (name: string) =>
  within(screen.getByRole("table", { name: "Agents" }))
    .getByRole("link", { name })
    .closest("tr")!;
const runRows = () => within(screen.getByRole("table", { name: "Eval runs" })).getAllByRole("row").slice(1);

describe("Eval Dashboard", () => {
  it("shows every agent with the values of its latest done run, the runs and both notes", async () => {
    renderPage(<EvalDashboardView />);
    await screen.findByRole("table", { name: "Agents" });

    const general = rowOf("General Reviewer");
    expect(within(general).getByRole("link")).toHaveAttribute("href", "/eval/a1");
    for (const text of ["deepseek/deepseek-chat", "v6", "Dec 2, 2026", "8 of 10", "83.3%", "75.0%"]) {
      expect(general).toHaveTextContent(text);
    }
    expect(general).toHaveTextContent(/Latest runFailedInternal error/);
    expect(general).toHaveTextContent("Recall of the last runs, oldest first: 50.0%, 83.3%");
    const cells = within(rowOf("Security")).getAllByRole("cell");
    expect(cells.map((c) => c.textContent)).toEqual(Array(8).fill("—"));
    // Why there are only dashes.
    expect(rowOf("Security")).toHaveTextContent("Security4 cases, never run");
    expect(rowOf("Empty")).toHaveTextContent("Emptyno cases");
    expect(rowOf("Stopped")).toHaveTextContent("Stopped1 case, no done run yet");
    expect(general).not.toHaveTextContent(/never run|no done run/);

    expect(runRows()).toHaveLength(2);
    expect(screen.getByText(/It does not send PR intent/)).toBeInTheDocument();
    expect(screen.getByText("The cost of evals is not included in Agent Performance.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("reads 40 runs on Show more and keeps the first 20, also when that read fails", async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => run({ id: `run${i}` }));
    let fail = true;
    api.routes["GET /eval/dashboard"] = (url) => {
      const limit = Number(url.searchParams.get("limit"));
      if (limit > 20 && fail) return { status: 500, body: { error: { code: "x", message: "down" } } };
      return { body: { ...DATA, runs: many(limit), has_more: limit < 40 } };
    };
    renderPage(<EvalDashboardView />);
    await screen.findByRole("table", { name: "Eval runs" });
    expect(runRows()).toHaveLength(20);

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByRole("alert", {}, SLOW)).toHaveTextContent("could not be refreshed");
    expect(runRows()).toHaveLength(20);

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(runRows()).toHaveLength(40));
    expect(api.calls).toContain("GET /eval/dashboard?limit=40");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("Show more keeps the focus while it reads; the last one gives it to the first new run", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const many = (n: number) => Array.from({ length: n }, (_, i) => run({ id: `run${i}` }));
    api.routes["GET /eval/dashboard"] = (url) => {
      const limit = Number(url.searchParams.get("limit"));
      return { body: { ...DATA, runs: many(limit), has_more: limit < 40 }, wait: limit > 20 ? gate : undefined };
    };
    renderPage(<EvalDashboardView />);
    const more = await screen.findByRole("button", { name: "Show more" });
    more.focus();
    fireEvent.click(more);
    fireEvent.click(more);
    expect(more).toHaveAttribute("aria-disabled", "true");
    expect(more).toHaveFocus();
    expect(more).toBeEnabled();

    await act(async () => release());
    await waitFor(() => expect(runRows()).toHaveLength(40));
    expect(more).not.toBeInTheDocument();
    expect(within(runRows()[20]!).getByRole("button")).toHaveFocus();
    expect(api.calls.filter((c) => c === "GET /eval/dashboard?limit=40")).toHaveLength(1);
  });

  it("asks once with the totals, then names the started and the skipped agents", async () => {
    api.routes["POST /eval/runs"] = () => ({
      body: {
        started: [{ agent: { id: "a1", name: "General Reviewer" }, run_id: "r9" }],
        skipped: [{ agent: { id: "a2", name: "Security" }, reason: "no_api_key" }],
      },
    });
    renderPage(<EvalDashboardView />);
    await screen.findByRole("table", { name: "Agents" });

    fireEvent.click(screen.getByRole("button", { name: "Run all agents" }));
    const dialog = screen.getByRole("dialog", { name: "Run evals of 2 agents" });
    expect(dialog).toHaveTextContent("General Reviewer, Security");
    expect(within(dialog).getByText("Reviews").nextElementSibling).toHaveTextContent("42");
    expect(api.calls.filter((c) => c.startsWith("POST"))).toEqual([]);

    // A live region is announced only when its text changes while it is on the page.
    const empty = screen.getAllByRole("status").filter((region) => region.textContent === "");
    fireEvent.click(within(dialog).getByRole("button", { name: "Start" }));
    const started = await screen.findByText("Started: General Reviewer");
    expect(empty).toContain(started.closest('[role="status"]'));
    expect(
      screen.getByText("Skipped: Security. There is no API key for the provider of the agent."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(api.calls.filter((c) => c.startsWith("POST"))).toEqual(['POST /eval/runs {"trials":3}']);
  });

  it("reads again every 2 seconds while a run is running", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const running = run({ id: "r3", status: "running", score: null, trials_finished: 12 });
    data = { ...DATA, agents: [row("a1", "General Reviewer", { newest: running })], runs: [running] };
    renderPage(<EvalDashboardView />);
    expect(await screen.findByText("12 of 30")).toBeInTheDocument();

    data = DATA;
    await act(() => vi.advanceTimersByTimeAsync(2100));
    await waitFor(() => expect(screen.queryByText("12 of 30")).not.toBeInTheDocument());
    expect(api.calls.filter((c) => c.startsWith("GET /eval/dashboard"))).toHaveLength(2);
  });

  it("loads without a number, offers Retry after a failed load, and says when there are no runs", async () => {
    let fail = true;
    api.routes["GET /eval/dashboard"] = () =>
      fail
        ? { status: 500, body: { error: { code: "x", message: "down" } } }
        : { body: { agents: [row("a3", "Empty", { cases_total: 0 })], runs: [], has_more: false } };
    renderPage(<EvalDashboardView />);
    expect(screen.getByRole("status")).not.toHaveTextContent(/\d/);
    const retry = await screen.findByRole("button", { name: "Retry" }, SLOW);

    fail = false;
    fireEvent.click(retry);
    expect(await screen.findByText("No runs yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all agents" })).toBeDisabled();
  });
});
