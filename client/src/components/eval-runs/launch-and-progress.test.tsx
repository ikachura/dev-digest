/* Launch and progress of an eval run (SPEC-11 AC-25, AC-26, AC-33). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { EvalAgentView, EvalRunDetail, EvalRunStatus } from "@devdigest/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useDeleteEvalCase, useRunEvalCase } from "@/lib/hooks/eval-cases";
import {
  useAgentEvals,
  useCancelEvalRun,
  useEvalDashboard,
  useEvalRun,
  useMakeCurrent,
  useStartEvalRun,
} from "@/lib/hooks/eval-runs";
import { LaunchDialog, RunProgress, type LaunchTarget } from ".";
import { TestApp, run, view } from "./test-fixtures";

const target = (over: Partial<LaunchTarget> = {}): LaunchTarget => ({
  id: "a1",
  name: "General Reviewer",
  cases: 10,
  estimate: { avg_trial_cost_usd: 0.001, estimated: true },
  ...over,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let answer: (method: string, path: string) => Response | Promise<Response>;
const fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
  answer(init?.method ?? "GET", new URL(url).pathname),
);
const requests = (method: string) =>
  fetchMock.mock.calls
    .filter(([, init]) => (init?.method ?? "GET") === method)
    .map(([url, init]) => `${new URL(url).pathname}${init?.body ? ` ${String(init.body)}` : ""}`);

beforeEach(() => {
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** Value next to a name of the totals. */
const total = (name: string) => screen.getByText(name).nextElementSibling!.textContent;

describe("LaunchDialog", () => {
  it("chooses 3 trials at first and shows the reviews and the estimate of each choice", () => {
    render(<LaunchDialog targets={[target()]} onStart={vi.fn()} onClose={vi.fn()} />, { wrapper: TestApp });
    expect(screen.getByRole("dialog", { name: "Run eval: General Reviewer" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).value)).toEqual(["1", "3", "5"]);
    expect(screen.getByRole("radio", { name: "3" })).toBeChecked();
    expect([total("Reviews"), total("Estimated cost")]).toEqual(["30", "~$0.0300"]);
    fireEvent.click(screen.getByRole("radio", { name: "5" }));
    expect([total("Reviews"), total("Estimated cost")]).toEqual(["50", "~$0.0500"]);
  });

  it("says when there is no estimate, and adds up several agents", () => {
    const none = { avg_trial_cost_usd: null, estimated: false };
    render(<LaunchDialog targets={[target({ estimate: none })]} onStart={vi.fn()} onClose={vi.fn()} />, {
      wrapper: TestApp,
    });
    expect(total("Estimated cost")).toBe("no estimate");
    cleanup();

    const targets = [
      target({ estimate: { avg_trial_cost_usd: 0.002, estimated: false } }),
      target({ id: "a2", name: "Security", cases: 4, estimate: none }),
    ];
    render(<LaunchDialog targets={targets} onStart={vi.fn()} onClose={vi.fn()} />, { wrapper: TestApp });
    expect(screen.getByRole("dialog", { name: "Run evals of 2 agents" })).toBeInTheDocument();
    expect([total("Agents"), total("Cases"), total("Reviews")]).toEqual(["General Reviewer, Security", "14", "42"]);
    expect(total("Estimated cost")).toBe("$0.0600Not included: 1 agent without an estimate");
  });

  it("starts with the chosen trials, shows a refusal, and closes after a launch that succeeded", async () => {
    const onClose = vi.fn();
    function Page() {
      const start = useStartEvalRun();
      return (
        <LaunchDialog
          targets={[target()]}
          onStart={(trials) => start.mutateAsync({ agentId: "a1", trials })}
          onClose={onClose}
        />
      );
    }
    answer = () =>
      json({ error: { code: "eval_run_refused", message: "x", details: { reason: "run_in_progress" } } }, 409);
    render(<Page />, { wrapper: TestApp });
    fireEvent.click(screen.getByRole("radio", { name: "1" }));
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The agent already has a run in progress.");
    expect(onClose).not.toHaveBeenCalled();

    answer = () => json({ run_id: "r9" }, 201);
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(requests("POST")).toEqual(['/agents/a1/eval-runs {"trials":1}', '/agents/a1/eval-runs {"trials":1}']);
  });
});

describe("a run in progress", () => {
  const running = (finished: number, failed = 0) =>
    run({ status: "running", score: null, trials_finished: finished, trials_failed: failed });
  const viewOf = (r: EvalAgentView["runs"][number]) =>
    view({ running: r.status === "running" ? r : null, runs: [r] });
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  function Page() {
    const { data } = useAgentEvals("a1", null);
    const cancel = useCancelEvalRun();
    return (
      <RunProgress run={data?.running ?? data?.runs[0] ?? null} onCancel={cancel.mutate} cancelling={cancel.isPending} />
    );
  }

  it("Cancel keeps the focus while the request is on its way, and sends once", () => {
    const onCancel = vi.fn();
    const { rerender } = render(<RunProgress run={running(1)} onCancel={onCancel} />, { wrapper: TestApp });
    const cancel = screen.getByRole("button", { name: /^Cancel/ });
    cancel.focus();
    fireEvent.click(cancel);
    rerender(<RunProgress run={running(1)} onCancel={onCancel} cancelling />);
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveFocus();
    expect(cancel).toBeEnabled();
    expect(cancel).toHaveAttribute("aria-disabled", "true");
  });

  it("is read every 2 seconds until it ends, and only its status is announced", async () => {
    vi.useFakeTimers();
    let current = running(11);
    answer = () => json(viewOf(current));
    render(<Page />, { wrapper: TestApp });
    await wait(0);
    expect(screen.getByText("11 of 30")).toBeInTheDocument();
    const announced = screen.getByRole("status");
    expect(announced).toHaveTextContent(/^Latest eval run of General Reviewer: Running$/);

    current = running(12, 1);
    await wait(1900);
    expect(screen.getByText("11 of 30")).toBeInTheDocument();
    await wait(200);
    expect(screen.getByText("12 of 30")).toBeInTheDocument();
    expect(screen.getByText("1 failed")).toBeInTheDocument();
    expect(announced).toHaveTextContent(/Running$/);

    current = run({ status: "partial", reason: "trials_failed" });
    await wait(2000);
    expect(screen.queryByText("12 of 30")).not.toBeInTheDocument();
    expect(announced).toHaveTextContent(/^Latest eval run of General Reviewer: Partial$/);
    const reads = fetchMock.mock.calls.length;
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(reads);
  });

  it("Cancel sends the request and reads the view again at once", async () => {
    let current = running(12);
    answer = (method) => {
      if (method === "GET") return json(viewOf(current));
      current = run({ status: "cancelled", reason: "cancelled", score: null });
      return json({ ok: true });
    };
    render(<Page />, { wrapper: TestApp });
    fireEvent.click(await screen.findByRole("button", { name: "Cancel the eval run of General Reviewer" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/Cancelled$/));
    expect(requests("POST")).toEqual(["/eval-runs/r1/cancel"]);
  });

  it("a view that is gone is not read again, and the dashboard keeps its rows while more are loaded", async () => {
    vi.useFakeTimers();
    answer = () => json(viewOf(running(1)));
    renderHook(() => useAgentEvals("a1", { kind: "1d" }), { wrapper: TestApp });
    await wait(0);
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/agents\/a1\/evals\?period=1d$/);
    answer = () => json({ error: { code: "not_found", message: "x" } }, 404);
    await wait(2000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    answer = () => json({ agents: [], runs: [run()], has_more: true });
    const { result, rerender } = renderHook(({ limit }) => useEvalDashboard(limit), {
      wrapper: TestApp,
      initialProps: { limit: 20 },
    });
    await wait(0);
    answer = () => new Promise<Response>(() => {});
    rerender({ limit: 40 });
    expect(result.current.data?.runs).toHaveLength(1);
  });

  it("details are not read again while a list says running, and are read after it says that the run ended", async () => {
    vi.useFakeTimers();
    let current = running(1);
    answer = () => json({ run: current, cases: [] } as unknown as EvalRunDetail);
    const { result, rerender } = renderHook(({ shown }) => useEvalRun("r1", shown), {
      wrapper: TestApp,
      initialProps: { shown: "running" as EvalRunStatus },
    });
    await wait(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    current = run();
    rerender({ shown: "done" });
    await wait(2100);
    expect(result.current.data?.run.status).toBe("done");
    await wait(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("changes", () => {
  it("make-current puts the saved agent into the cache at once: a form that mounts then must not start with the old prompt", async () => {
    const saved = { id: "a1", version: 8, system_prompt: "restored" };
    // Every read after the change hangs.
    answer = (method) => (method === "POST" ? json(saved) : new Promise<Response>(() => {}));
    const { result } = renderHook(() => ({ qc: useQueryClient(), make: useMakeCurrent() }), { wrapper: TestApp });
    result.current.qc.setQueryData(["agent", "a1"], { id: "a1", version: 7, system_prompt: "old" });
    act(() => result.current.make.mutate("r1"));
    await waitFor(() => expect(result.current.make.isSuccess).toBe(true));
    expect(result.current.qc.getQueryData(["agent", "a1"])).toEqual(saved);
  });

  it.each([
    ["a refused run of a case", 409],
    ["a deleted case", 404],
  ])("%s reads the view again", async (_name, status) => {
    answer = (method) => (method === "GET" ? json(view()) : json({ error: { code: "x", message: "x" } }, status));
    const { result } = renderHook(
      () => ({ view: useAgentEvals("a1", null), run: useRunEvalCase(), remove: useDeleteEvalCase() }),
      { wrapper: TestApp },
    );
    await waitFor(() => expect(result.current.view.isSuccess).toBe(true));
    expect(requests("GET")).toHaveLength(1);
    const change = status === 409 ? result.current.run : result.current.remove;
    act(() => change.mutate("c1"));
    await waitFor(() => expect(requests("GET")).toHaveLength(2));
  });
});

describe("RunProgress and the focus", () => {
  it("takes the focus of its Cancel button when the run ends, and only then", () => {
    const ui = (status: "running" | "cancelled") => (
      <TestApp>
        <button>elsewhere</button>
        <RunProgress run={run({ status })} onCancel={() => {}} />
      </TestApp>
    );
    const { rerender } = render(ui("running"));
    screen.getByRole("button", { name: /Cancel the eval run/ }).focus();
    rerender(ui("cancelled"));
    // the button is gone, and a keyboard user must not start again from the top of the page
    expect(screen.getByRole("status").parentElement).toHaveFocus();

    rerender(ui("running"));
    screen.getByRole("button", { name: "elsewhere" }).focus();
    rerender(ui("cancelled"));
    // the end of a run must not pull the focus away from other work
    expect(screen.getByRole("button", { name: "elsewhere" })).toHaveFocus();
  });
});
