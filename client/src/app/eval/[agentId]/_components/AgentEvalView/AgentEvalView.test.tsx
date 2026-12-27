/* /eval/:agentId over the real hooks and a mocked API (SPEC-11 AC-49, AC-52, AC-53,
   AC-55, AC-74, AC-75). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { EvalAgentView, EvalCaseSummary } from "@devdigest/shared";
import { agent, caseResult, config, finding, point, run, trial, view } from "@/components/eval-runs/test-fixtures";
import { fakeApi, renderPage } from "../../../test-app";
import { AgentEvalView } from "./AgentEvalView";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ agentId: "a1" }),
  usePathname: () => "/eval/a1",
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const evalCase: EvalCaseSummary = {
  id: "c1",
  name: "lost promise",
  severity: null,
  category: null,
  expected: 1,
  is_empty: false,
  got: null,
  state: "failed",
  changed: false,
  last_run_id: "r1",
};

const latest = run();
const FULL: EvalAgentView = view({
  cases: [evalCase],
  estimate: { avg_trial_cost_usd: 0.001, estimated: true },
  runs: [run({ id: "r2", status: "failed", score: null }), latest],
  current: latest,
  delta: { recall: -0.1, precision: 0, citation_accuracy: null, cost_usd: 0 },
  trend: [point({ run_id: "r0" }), point()],
  alert: { metrics: [{ metric: "recall", points: 10 }], from_version: 5, to_version: 6, cases: ["lost promise"] },
});

/** The eval hooks try a failed read once more, after a second. */
const SLOW = { timeout: 3000 };

let api: ReturnType<typeof fakeApi>;
let data: EvalAgentView;

beforeEach(() => {
  data = FULL;
  nav.query = "";
  nav.push.mockClear();
  nav.replace.mockClear();
  api = fakeApi();
  api.routes["GET /agents/a1/evals"] = () => ({ body: data });
  api.routes["GET /agents"] = () => ({ body: [agent, { ...agent, id: "a2", name: "Security" }] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Eval page of an agent", () => {
  it("has every part, takes the period from the address and keeps it on another agent", async () => {
    nav.query = "period=custom&from=2026-12-01&to=2026-12-20";
    renderPage(<AgentEvalView />);
    await screen.findByRole("table", { name: "Eval runs" });

    expect(api.calls.find((c) => c.includes("/evals"))).toMatch(/\/agents\/a1\/evals\?from=.+&to=.+/);
    expect(screen.getByRole("link", { name: "All agents" })).toHaveAttribute("href", "/eval");
    expect(screen.getByRole("button", { name: "Run eval" })).toBeEnabled();
    // The card shows the done run, not the newer failed one.
    expect(screen.getByRole("group", { name: "Recall" })).toHaveTextContent("83.3%");
    expect(screen.getByRole("heading", { name: /worse than the earlier comparable run/ })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Metric trend" })).toBeInTheDocument();
    expect(screen.getByText("The cost of evals is not included in Agent Performance.")).toBeInTheDocument();
    expect(screen.getByText(/It does not send PR intent/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "1 day" }));
    expect(nav.replace).toHaveBeenCalledWith("/eval/a1?period=1d", { scroll: false });
    await screen.findByRole("option", { name: "Security" });
    fireEvent.change(screen.getByRole("combobox", { name: "Agent" }), { target: { value: "a2" } });
    expect(nav.push).toHaveBeenCalledWith("/eval/a2?period=custom&from=2026-12-01&to=2026-12-20");

    fireEvent.click(screen.getByRole("button", { name: "Run eval" }));
    expect(screen.getByRole("dialog", { name: "Run eval: General Reviewer" })).toHaveTextContent("~$0.0030");
  });

  it("opens the form of the case from an unlabelled finding, with nothing saved", async () => {
    api.routes["GET /eval-runs/r1"] = () => ({
      body: {
        run: latest,
        config: config(),
        cases: [caseResult({ trials: [trial({ findings: [{ finding: finding(), match: "unlabelled" }] })] })],
      },
    });
    api.routes["GET /eval-cases/c1"] = () => ({
      body: {
        case: {
          id: "c1",
          agent_id: "a1",
          finding_id: null,
          name: "lost promise",
          input_diff: "",
          input_meta: { title: null, description: null },
          expected_output: [],
          notes: null,
        },
        last_result: null,
      },
    });
    renderPage(<AgentEvalView />);
    const table = await screen.findByRole("table", { name: "Eval runs" });
    fireEvent.click(within(table).getAllByRole("button", { name: /Open the run of/ })[1]!);
    fireEvent.click(await screen.findByRole("button", { name: "Add as expectation: Missing await" }));
    expect(await screen.findByDisplayValue("lost promise")).toBeInTheDocument();
    expect(screen.getByDisplayValue("src/a.ts")).toBeInTheDocument();
    expect(api.calls.filter((c) => !c.startsWith("GET"))).toEqual([]);
  });

  it("disables Run eval while a run is in progress, and says how a case run ended", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const running = run({ id: "r7", kind: "case", status: "running", score: null, trials_total: 1, trials_finished: 0 });
    data = { ...FULL, running };
    let ended = running;
    api.routes["GET /eval-runs/r7"] = () => ({ body: { run: ended, config: config(), cases: [caseResult()] } });
    renderPage(<AgentEvalView />);
    expect(await screen.findByText("0 of 1")).toBeInTheDocument();
    const start = screen.getByRole("button", { name: "Run eval" });
    expect(start).toBeDisabled();
    expect(start).toHaveAccessibleDescription("An eval run of this agent is in progress.");

    ended = run({ ...running, status: "cancelled", reason: "cancelled" });
    data = FULL;
    await act(() => vi.advanceTimersByTimeAsync(2100));
    expect(await screen.findByText("Latest eval run of General Reviewer: Cancelled")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Case run: lost promise" })).toHaveTextContent("Stopped by the user");
    expect(start).toBeEnabled();
  });

  it.each([
    ["No eval cases yet", view({ has_runs: false }), false],
    ["No runs yet", view({ cases: [evalCase], has_runs: false }), true],
    ["No runs in this period", view({ cases: [evalCase] }), true],
  ])('empty state "%s"', async (title, answer, canRun) => {
    data = answer;
    renderPage(<AgentEvalView />);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Recall" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run eval" })).toHaveProperty("disabled", !canRun);
    expect(screen.getByRole("group", { name: "Period" })).toBeInTheDocument();
  });

  it("loads without a number, offers Retry, keeps the data when a later read fails", async () => {
    let fail = true;
    api.routes["GET /agents/a1/evals"] = () =>
      fail ? { status: 500, body: { error: { code: "x", message: "down" } } } : { body: data };
    const { client } = renderPage(<AgentEvalView />);
    const loading = screen.getByText("Loading the statistics…").closest('[role="status"]')!;
    expect(loading).not.toHaveTextContent(/\d/);
    const retry = await screen.findByRole("button", { name: "Retry" }, SLOW);

    fail = false;
    fireEvent.click(retry);
    await screen.findByRole("table", { name: "Eval runs" });

    fail = true;
    await client.refetchQueries({ queryKey: ["evals"] });
    expect(await screen.findByRole("alert", {}, SLOW)).toHaveTextContent("could not be refreshed");
    expect(screen.getByRole("table", { name: "Eval runs" })).toBeInTheDocument();
  });

  it("says that an unknown agent was not found", async () => {
    api.routes["GET /agents/a1/evals"] = () => ({
      status: 404,
      body: { error: { code: "not_found", message: "Agent not found" } },
    });
    renderPage(<AgentEvalView />);
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Eval Dashboard" })).toHaveAttribute("href", "/eval");
  });
});
