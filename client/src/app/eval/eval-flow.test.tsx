/* Flows of the eval page of an agent (SPEC-11 AC-33, AC-60, AC-74; Accessibility).
   Only `fetch`, the address and the clock are fakes; hooks and components are real. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import type { EvalAgentView, EvalCaseSummary, EvalRunRecord } from "@devdigest/shared";
import { agent, caseResult, comparison, config, day, run, trial, view } from "@/components/eval-runs/test-fixtures";
import { fakeApi, renderPage } from "./test-app";
import { AgentEvalView } from "./[agentId]/_components/AgentEvalView/AgentEvalView";

vi.mock("next/navigation", () => ({
  useParams: () => ({ agentId: "a1" }),
  usePathname: () => "/eval/a1",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const evalCase: EvalCaseSummary = {
  id: "c1",
  name: "lost promise",
  severity: null,
  category: null,
  expected: 1,
  is_empty: false,
  got: null,
  state: "passed",
  changed: false,
  last_run_id: "r2",
};
const older = run({ id: "r1", ran_at: day(1) });
const newer = run({ id: "r2", ran_at: day(2) });
const started = (over: Partial<EvalRunRecord> = {}) =>
  run({ id: "r9", ran_at: day(3), status: "running", score: null, trials_finished: 0, ...over });
const viewOf = (runs: EvalRunRecord[]): EvalAgentView =>
  view({ cases: [evalCase], runs, current: newer, running: runs.find((r) => r.status === "running") ?? null });

let api: ReturnType<typeof fakeApi>;
let runs: EvalRunRecord[];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  runs = [newer, older];
  api = fakeApi();
  api.routes["GET /agents/a1/evals"] = () => ({ body: viewOf(runs) });
  api.routes["GET /agents"] = () => ({ body: [agent] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const sent = () => api.calls.filter((c) => !c.startsWith("GET"));
const reads = (path: string) => api.calls.filter((c) => c.split("?")[0] === `GET ${path}`).length;
const button = (name: string | RegExp) => screen.getByRole("button", { name });

/** Enter or Space on the focused control. jsdom does not make the click that a browser
    makes for a native button or input, so only such a control gets one here. */
function press(key: "Enter" | " " = "Enter") {
  const el = document.activeElement as HTMLElement;
  expect(["BUTTON", "INPUT"]).toContain(el.tagName);
  expect(el).not.toHaveAttribute("tabindex", "-1");
  expect(el).toBeEnabled();
  if (fireEvent.keyDown(el, { key })) fireEvent.click(el);
}
/** Focus as Tab would give it: a disabled control does not take it. */
function focus(el: HTMLElement) {
  act(() => el.focus());
  expect(el).toHaveFocus();
}
const escape = () => fireEvent.keyDown(document.activeElement!, { key: "Escape" });

describe("eval page flows", () => {
  it("with the keyboard only: launch, progress, cancel, select two runs, compare, close; focus returns", async () => {
    api.routes["POST /agents/a1/eval-runs"] = () => {
      runs = [started(), newer, older];
      return { status: 201, body: { run_id: "r9" } };
    };
    api.routes["POST /eval-runs/r9/cancel"] = () => {
      runs = [started({ status: "cancelled", reason: "cancelled" }), newer, older];
      return { body: { ok: true } };
    };
    api.routes["GET /eval-runs/compare"] = () => ({
      body: comparison({ left: { ...comparison().left, run: older }, right: { ...comparison().right, run: newer } }),
    });
    renderPage(<AgentEvalView />);
    await screen.findByRole("table", { name: "Eval runs" });
    const launch = button("Run eval");

    // Closed without a start: nothing is sent and the focus is back.
    focus(launch);
    press();
    expect(screen.getByRole("dialog", { name: "Run eval: General Reviewer" })).toBeInTheDocument();
    expect(button("Start")).toHaveFocus();
    escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await advance(0);
    expect(launch).toHaveFocus();
    expect(sent()).toEqual([]);

    press();
    focus(screen.getByRole("radio", { name: "1" }));
    press(" ");
    focus(button("Start"));
    press();
    expect(await screen.findByText("0 of 30")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(sent()).toEqual(['POST /agents/a1/eval-runs {"trials":1}']);
    expect(launch).toBeDisabled();

    runs = [started({ trials_finished: 12 }), newer, older];
    await advance(2100);
    expect(await screen.findByText("12 of 30")).toBeInTheDocument();

    focus(button("Cancel the eval run of General Reviewer"));
    press();
    expect(await screen.findByText("Latest eval run of General Reviewer: Cancelled")).toBeInTheDocument();
    expect(screen.queryByText("12 of 30")).not.toBeInTheDocument();
    expect(sent().slice(1)).toEqual(["POST /eval-runs/r9/cancel"]);
    expect(launch).toBeEnabled();

    for (const n of [2, 1]) {
      focus(screen.getByRole("checkbox", { name: `Select the run of Dec ${n}, 2026, 12:00 PM` }));
      press(" ");
    }
    const compare = button("Compare");
    focus(compare);
    press();
    const drawer = await screen.findByRole("dialog", { name: "Comparison of two runs" });
    expect(await within(drawer).findByRole("table", { name: "Values" })).toBeInTheDocument();
    expect(drawer).toHaveFocus();
    expect(api.calls).toContain("GET /eval-runs/compare?a=r1&b=r2");
    escape();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(compare).toHaveFocus();

    // And with the close button of the drawer.
    press();
    focus(within(await screen.findByRole("dialog")).getByRole("button", { name: "Close" }));
    press();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(compare).toHaveFocus();
  });

  it("after a start with the keyboard the focus is not lost", async () => {
    api.routes["POST /agents/a1/eval-runs"] = () => {
      runs = [started(), newer, older];
      return { status: 201, body: { run_id: "r9" } };
    };
    renderPage(<AgentEvalView />);
    await screen.findByRole("table", { name: "Eval runs" });
    focus(button("Run eval"));
    press();
    press();
    expect(await screen.findByText("0 of 30")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await advance(0);
    // "Run eval" is disabled now, so a browser cannot keep the focus on it.
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toBeEnabled();
  });

  it("a run that ends while its drawer is open is shown with its result, then not read again", async () => {
    const live = started({ trials: 1, trials_total: 1 });
    runs = [live, newer];
    let detail = { run: live, config: config(), cases: [caseResult({ state: "incomplete", trials: [trial({ status: "waiting", passed: null })] })] };
    api.routes["GET /eval-runs/r9"] = () => ({ body: detail });
    renderPage(<AgentEvalView />);
    await screen.findByRole("table", { name: "Eval runs" });
    fireEvent.click(button("Open the run of Dec 3, 2026, 12:00 PM"));
    const drawer = await screen.findByRole("dialog", { name: "Eval run of General Reviewer" });
    expect(await within(drawer).findByRole("region", { name: "Trial 1" })).toHaveTextContent("Trial 1: waiting");
    await advance(4100);
    expect(reads("/eval-runs/r9")).toBe(1);

    const done = started({ status: "done", trials: 1, trials_total: 1, trials_finished: 1 });
    runs = [done, newer];
    detail = { run: done, config: config(), cases: [caseResult()] };
    await advance(2100); // the list learns it
    await advance(2100); // then the drawer reads again
    expect(within(drawer).getByRole("region", { name: "Trial 1" })).toHaveTextContent("Trial 1: passed");
    expect(within(drawer).getByRole("article", { name: "lost promise" })).toHaveTextContent("Passed 1/1");
    const before = api.calls.length;
    await advance(10_000);
    expect(api.calls.length).toBe(before);
  });

  it("keeps the data when a read during a run fails with 500, and stops reading after a 404", async () => {
    runs = [started({ trials_finished: 7 }), newer];
    let status = 200;
    api.routes["GET /agents/a1/evals"] = () =>
      status === 200
        ? { body: viewOf(runs) }
        : { status, body: { error: { code: status === 404 ? "not_found" : "internal", message: "x" } } };
    renderPage(<AgentEvalView />);
    expect(await screen.findByText("7 of 30")).toBeInTheDocument();

    status = 500;
    await advance(2100);
    await advance(1500); // the one retry
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(screen.getByText("7 of 30")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Eval runs" })).toBeInTheDocument();

    // It goes on reading, and the notice goes away.
    status = 200;
    runs = [started({ trials_finished: 9 }), newer];
    await advance(2100);
    expect(await screen.findByText("9 of 30")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    status = 404;
    await advance(2100);
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(screen.getByRole("table", { name: "Eval runs" })).toBeInTheDocument();
    const before = reads("/agents/a1/evals");
    expect(before).toBeGreaterThan(1);
    await advance(10_000);
    expect(reads("/agents/a1/evals")).toBe(before);
  });
});
