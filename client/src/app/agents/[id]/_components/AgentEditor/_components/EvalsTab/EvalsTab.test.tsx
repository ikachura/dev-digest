/* Evals tab of the agent editor (SPEC-11): only `fetch` is a fake; hooks and the shared
   eval components are real. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { EvalAgentView, EvalCaseSummary } from "@devdigest/shared";
import { caseResult, config, finding, run, trial, view } from "@/components/eval-runs/test-fixtures";
import agentMetrics from "../../../../../../../../messages/en/agentMetrics.json";
import agents from "../../../../../../../../messages/en/agents.json";
import common from "../../../../../../../../messages/en/common.json";
import evalCase from "../../../../../../../../messages/en/evalCase.json";
import evalRuns from "../../../../../../../../messages/en/evalRuns.json";
import { EvalsTab } from "./EvalsTab";

const row = (over: Partial<EvalCaseSummary> = {}): EvalCaseSummary => ({
  id: "c1",
  name: "lost promise",
  severity: "WARNING",
  category: "bug",
  expected: 1,
  is_empty: false,
  got: [1, 1],
  state: "passed",
  changed: false,
  last_run_id: "r1",
  ...over,
});
const LONG = "a very long case name that does not fit into one line of the list ".repeat(3).trim();
const CASES = [
  row(),
  row({ id: "c2", name: "sql injection", state: "failed", expected: 2, got: [0, 1] }),
  row({ id: "c3", name: "broken run", state: "incomplete", got: null }),
  row({ id: "c4", name: LONG, state: "never_run", got: null, last_run_id: null }),
  row({ id: "c5", name: "clean rename", changed: true, expected: 0, is_empty: true, severity: null, category: null, got: [0, 0] }),
];

const api = {
  view: view(),
  status: 200,
  runStatus: 201,
  /** The run that "Run" of a case starts. */
  caseRun: run(),
  refusal: "no_api_key",
  calls: [] as { method: string; path: string; body?: unknown }[],
};
const sent = (method: string) => api.calls.filter((c) => c.method === method);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const savedCase = {
  case: {
    id: "c1",
    agent_id: "a1",
    finding_id: null,
    name: "lost promise",
    input_diff: "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -10 +10,3 @@\n a\n+b\n+c",
    input_meta: { title: null, description: null },
    expected_output: [],
    notes: null,
  },
  last_result: null,
};

beforeEach(() => {
  Object.assign(api, { view: fullView(), status: 200, runStatus: 201, refusal: "no_api_key", calls: [] });
  api.caseRun = run({ id: "r9", kind: "case" });
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    const method = init?.method ?? "GET";
    api.calls.push({ method, path: pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (pathname === "/agents/a1/evals") return json(api.view, api.status);
    if (pathname === "/eval-cases/c1/run") {
      return api.runStatus === 201
        ? json({ run_id: "r9" }, 201)
        : json({ error: { code: "eval_run_refused", message: "no", details: { reason: api.refusal } } }, 409);
    }
    if (pathname === "/eval-cases/c1") return json(method === "DELETE" ? savedCase.case : savedCase);
    if (pathname === "/agents/a1/eval-runs") return json({ run_id: "r9" }, 201);
    if (pathname === "/eval-runs/r9") return json({ run: api.caseRun, config: config(), cases: [caseResult()] });
    if (pathname === "/eval-runs/r1") {
      const unlabelled = { finding: finding(), match: "unlabelled" as const };
      return json({
        run: run(),
        config: config(),
        cases: [caseResult({ trials: [trial({ findings: [unlabelled] })] })],
      });
    }
    return json([]);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fullView(over: Partial<EvalAgentView> = {}): EvalAgentView {
  return view({ cases: CASES, cases_passed: 1, runs: [run()], current: run(), ...over });
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents, agentMetrics, common, evalCase, evalRuns }}>
        <EvalsTab agentId="a1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

/** A real click also focuses the button. */
function press(el: HTMLElement) {
  el.focus();
  fireEvent.click(el);
}

const caseItem = (name: string) => screen.getByRole("listitem", { name });

describe("EvalsTab", () => {
  it("shows the tiles of the latest done run, the link, the notes, the history and a row per case", async () => {
    renderTab();
    expect(await screen.findByRole("heading", { name: "Eval cases · 1 of 5 passed" })).toBeInTheDocument();

    expect(within(screen.getByRole("group", { name: "Recall" })).getByText("83.3%")).toBeInTheDocument();
    expect(within(screen.getByRole("group", { name: "Precision" })).getByText("75.0%")).toBeInTheDocument();
    const grounding = screen.getByRole("group", { name: "Grounding pass rate" });
    expect(within(grounding).getByText("—")).toBeInTheDocument();
    expect(within(grounding).getByText("2 dropped citations")).toBeInTheDocument();
    expect(grounding).toHaveAccessibleDescription("A valid citation does not prove that the finding is right.");
    expect(within(screen.getByRole("group", { name: "Cases passed" })).getByText("8 of 10")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: "View full dashboard" })).toHaveAttribute("href", "/eval/a1");
    expect(screen.getByText(/It does not send PR intent/)).toBeInTheDocument();
    expect(screen.getByText("The cost of evals is not included in Agent Performance.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Compare" })).toBeDisabled();
    expect(screen.queryByText("configuration changed since the last run")).not.toBeInTheDocument();

    const passed = caseItem("lost promise");
    expect(passed).toHaveTextContent("expected 1 finding, got 1");
    expect(passed).toHaveTextContent("Passed");
    expect(passed).toHaveTextContent(/warning/i);
    expect(passed).toHaveTextContent("bug");
    expect(caseItem("sql injection")).toHaveTextContent("expected 2 findings, got 0–1");
    expect(caseItem("sql injection")).toHaveTextContent("Failed");
    expect(caseItem("broken run")).toHaveTextContent("expected 1 finding, got —");
    expect(caseItem("broken run")).toHaveTextContent("Incomplete");
    expect(caseItem(LONG)).toHaveTextContent("Never run");
    expect(within(caseItem(LONG)).getByText(LONG)).toHaveAttribute("title", LONG);
    expect(caseItem("clean rename")).toHaveTextContent("empty []");
    expect(caseItem("clean rename")).toHaveTextContent("changed since last run");
    expect(passed).not.toHaveTextContent("changed since last run");
  });

  it("marks a configuration that changed since the last run", async () => {
    api.view = fullView({ config_changed: true });
    renderTab();
    expect(await screen.findByText("configuration changed since the last run")).toBeInTheDocument();
  });

  it("runs one case, shows a refusal, deletes only after the confirmation and opens the forms", async () => {
    api.runStatus = 409;
    renderTab();

    press(await screen.findByRole("button", { name: "Run lost promise" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("There is no API key for the provider of the agent.");
    api.runStatus = 201;
    press(screen.getByRole("button", { name: "Run lost promise" }));
    await waitFor(() => expect(sent("POST").map((c) => c.path)).toEqual(["/eval-cases/c1/run", "/eval-cases/c1/run"]));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());

    const remove = screen.getByRole("button", { name: "Delete lost promise" });
    press(remove);
    const confirm = screen.getByRole("dialog", { name: "Delete case?" });
    press(within(confirm).getByRole("button", { name: "Cancel" }));
    expect(sent("DELETE")).toHaveLength(0);
    expect(remove).toHaveFocus();
    press(remove);
    press(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete case" }));
    await waitFor(() => expect(sent("DELETE").map((c) => c.path)).toEqual(["/eval-cases/c1"]));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { name: /^Eval cases/ })).toHaveFocus();

    press(screen.getByRole("button", { name: "Edit lost promise" }));
    const edit = screen.getByRole("dialog", { name: "Eval case" });
    expect(await within(edit).findByDisplayValue("lost promise")).toBeInTheDocument();
    press(within(edit).getByRole("button", { name: "Cancel" }));

    press(screen.getByRole("button", { name: "New eval case" }));
    const fresh = screen.getByRole("dialog", { name: "New eval case" });
    expect(await within(fresh).findByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("shows how the run of a case ended, and never the older full run in its place", async () => {
    api.caseRun = run({
      id: "r9",
      kind: "case",
      status: "failed",
      reason: "trials_failed",
      error: "402 <i>no credits</i>",
      score: null,
    });
    renderTab();
    expect(await screen.findByText("Latest eval run of General Reviewer: Done")).toBeInTheDocument();
    press(screen.getByRole("button", { name: "Run lost promise" }));
    const outcome = await screen.findByRole("group", { name: "Case run: lost promise" });
    for (const text of ["Failed", "Some trials failed", "402 <i>no credits</i>"]) expect(outcome).toHaveTextContent(text);
    expect(screen.getByText("Latest eval run of General Reviewer: Failed")).toBeInTheDocument();
    expect(screen.queryByText("Latest eval run of General Reviewer: Done")).not.toBeInTheDocument();
  });

  it("'Run' of a case keeps the focus, and a double click starts one run", async () => {
    api.caseRun = run({ id: "r9", kind: "case", status: "running", score: null });
    renderTab();
    const runCase = await screen.findByRole("button", { name: "Run lost promise" });
    press(runCase);
    fireEvent.click(runCase);
    expect(runCase).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("Latest eval run of General Reviewer: Running")).toBeInTheDocument();
    fireEvent.click(runCase);
    // A browser takes the focus from a disabled button; jsdom does not.
    expect(runCase).toHaveFocus();
    expect(runCase).toBeEnabled();
    expect(sent("POST").map((c) => c.path)).toEqual(["/eval-cases/c1/run"]);
  });

  it("a refusal goes away when a run is seen", async () => {
    Object.assign(api, { runStatus: 409, refusal: "run_in_progress" });
    const qc = renderTab();
    await screen.findByRole("button", { name: "Run lost promise" });
    // Started in another tab; this one learns it from the refusal.
    const running = run({ id: "r2", status: "running", score: null });
    const before = api.view;
    api.view = fullView({ running, runs: [running, run()] });
    press(screen.getByRole("button", { name: "Run lost promise" }));
    expect(await screen.findByText("30 of 30")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
    api.view = before;
    await act(() => qc.refetchQueries({ queryKey: ["evals"] }));
    await waitFor(() => expect(screen.queryByText("30 of 30")).not.toBeInTheDocument());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("disables every launch while a run is in progress and cancels it", async () => {
    const running = run({ id: "r2", status: "running", trials_finished: 12, score: null });
    api.view = fullView({ running, runs: [running, run()] });
    renderTab();

    expect(await screen.findByText("12 of 30")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
    const runCase = screen.getByRole("button", { name: "Run lost promise" });
    expect(runCase).toHaveAttribute("aria-disabled", "true");
    press(runCase);
    expect(runCase).toHaveAccessibleDescription(
      "An eval run of this agent is in progress.",
    );
    press(screen.getByRole("button", { name: "Cancel the eval run of General Reviewer" }));
    await waitFor(() => expect(sent("POST").map((c) => c.path)).toEqual(["/eval-runs/r2/cancel"]));
  });

  it("launches all cases after the dialog", async () => {
    renderTab();
    press(await screen.findByRole("button", { name: "Run all evals" }));
    expect(sent("POST")).toHaveLength(0);
    press(within(screen.getByRole("dialog")).getByRole("button", { name: "Start" }));
    await waitFor(() => expect(sent("POST")).toEqual([{ method: "POST", path: "/agents/a1/eval-runs", body: { trials: 3 } }]));
  });

  it("opens the form of the case from 'Add as expectation' in the details of a run", async () => {
    renderTab();
    press(await screen.findByRole("button", { name: /^Open the run of/ }));
    press(await screen.findByRole("button", { name: "Add as expectation: Missing await" }));
    const form = await screen.findByRole("dialog", { name: "Eval case" });
    expect(await within(form).findByDisplayValue("src/a.ts")).toBeInTheDocument();
    expect(sent("POST")).toHaveLength(0);
  });

  it("loads without numbers, offers Retry, and keeps the data when a refresh fails", async () => {
    api.status = 500;
    const qc = renderTab();
    expect(screen.getByRole("status")).not.toHaveTextContent(/\d/);

    // The hook tries once more, a second later.
    const retry = await screen.findByRole("button", { name: "Retry" }, { timeout: 3000 });
    api.status = 200;
    press(retry);
    expect(await screen.findByRole("heading", { name: "Eval cases · 1 of 5 passed" })).toBeInTheDocument();

    api.status = 500;
    await act(() => qc.refetchQueries({ queryKey: ["evals"] }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be refreshed");
    expect(caseItem("lost promise")).toBeInTheDocument();
  });

  it("explains how to make a case, then says that there are no runs yet", async () => {
    api.view = view({ cases: [], has_runs: false });
    const qc = renderTab();
    expect(await screen.findByText("No eval cases yet")).toBeInTheDocument();
    expect(screen.getByText(/Turn into eval case/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeDisabled();
    expect(screen.queryByText("No runs yet")).not.toBeInTheDocument();

    api.view = view({ cases: CASES, has_runs: false });
    await act(() => qc.refetchQueries({ queryKey: ["evals"] }));
    expect(await screen.findByText("No runs yet")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeEnabled();
    expect(within(screen.getByRole("group", { name: "Cases passed" })).getByText("—")).toBeInTheDocument();
  });
});
