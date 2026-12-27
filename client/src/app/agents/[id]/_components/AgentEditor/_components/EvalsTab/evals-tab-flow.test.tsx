/* Flows of the Evals tab (SPEC-11 AC-8, AC-19, AC-55, AC-74). Only `fetch` and the clock are
   fakes; hooks and components are real. The fake keeps its data, so a view shows a change
   only when it is read again. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCase, EvalCaseInput, EvalCaseSummary, EvalRunRecord } from "@devdigest/shared";
import { agent, caseResult, config, finding, run, trial, view } from "@/components/eval-runs/test-fixtures";
import agentMetrics from "../../../../../../../../messages/en/agentMetrics.json";
import agents from "../../../../../../../../messages/en/agents.json";
import common from "../../../../../../../../messages/en/common.json";
import evalCase from "../../../../../../../../messages/en/evalCase.json";
import evalRuns from "../../../../../../../../messages/en/evalRuns.json";
import { EvalsTab } from "./EvalsTab";

const DIFF = "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -10,2 +10,3 @@\n const a = 1;\n+const key = 'x';\n const b = 2;";
const OLD = { type: "must_find" as const, file: "src/a.ts", start_line: 10, end_line: 10 };

const stored = (over: Partial<EvalCase> = {}): EvalCase => ({
  id: "c1",
  agent_id: "a1",
  finding_id: null,
  name: "lost promise",
  input_diff: DIFF,
  input_meta: { title: null, description: null },
  expected_output: [OLD],
  notes: null,
  ...over,
});

let cases: EvalCase[];
let states: Record<string, EvalCaseSummary["state"]>;
/** The case run started here, as the server has it. */
let caseRun: EvalRunRecord | null;
let runReadStatus: number;
let calls: { method: string; path: string; body?: unknown }[];

const summary = (c: EvalCase): EvalCaseSummary => ({
  id: c.id,
  name: c.name,
  severity: null,
  category: null,
  expected: c.expected_output.length,
  is_empty: c.expected_output.length === 0,
  got: null,
  state: states[c.id] ?? "never_run",
  changed: false,
  last_run_id: null,
});
const agentView = () =>
  view({
    cases: cases.map(summary),
    cases_passed: cases.filter((c) => states[c.id] === "passed").length,
    runs: [run()],
    current: run(),
    running: caseRun?.status === "running" ? caseRun : null,
  });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = (status: number) => json({ error: { code: status === 404 ? "not_found" : "internal", message: "x" } }, status);

function answer(method: string, path: string, body: unknown): Response {
  const id = path.split("/")[2]!;
  if (path === "/agents") return json([agent]);
  if (path === "/agents/a1/evals") return json(agentView());
  if (path === "/agents/a1/eval-cases") {
    const made = stored({ ...(body as EvalCaseInput), id: "c9", notes: null, finding_id: null });
    cases = [...cases, made];
    return json(made, 201);
  }
  if (path === "/eval-cases/c9/run") {
    caseRun = run({ id: "r9", kind: "case", status: "running", score: null, trials: 1, trials_total: 1, trials_finished: 0 });
    return json({ run_id: "r9" }, 201);
  }
  if (path.startsWith("/eval-cases/")) {
    if (method === "PUT") cases = cases.map((c) => (c.id === id ? { ...c, ...(body as EvalCaseInput) } as EvalCase : c));
    return json(method === "PUT" ? cases.find((c) => c.id === id) : { case: cases.find((c) => c.id === id), last_result: null });
  }
  if (path === "/eval-runs/r9") {
    if (runReadStatus !== 200) return failure(runReadStatus);
    return json({ run: caseRun, config: config(), cases: caseRun!.status === "running" ? [] : [caseResult()] });
  }
  if (path === "/eval-runs/r1") {
    const unlabelled = { finding: finding({ start_line: 11, end_line: 12 }), match: "unlabelled" as const };
    return json({ run: run(), config: config(), cases: [caseResult({ trials: [trial({ findings: [unlabelled] })] })] });
  }
  return json([]);
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  cases = [stored()];
  states = { c1: "passed" };
  caseRun = null;
  runReadStatus = 200;
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { pathname } = new URL(url);
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path: pathname, body });
    return answer(method, pathname, body);
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const changes = () => calls.filter((c) => c.method !== "GET");
const reads = (path: string) => calls.filter((c) => c.method === "GET" && c.path === path).length;

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents, agentMetrics, common, evalCase, evalRuns }}>
        <EvalsTab agentId="a1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

/** A new case, filled in and run from the form. */
async function runNewCase() {
  renderTab();
  fireEvent.click(await screen.findByRole("button", { name: "New eval case" }));
  const form = screen.getByRole("dialog", { name: "New eval case" });
  const type = (label: string, value: string) =>
    fireEvent.change(within(form).getByLabelText(label), { target: { value } });
  type("Name", "hard-coded key");
  type("Diff", DIFF);
  type("Expected output as JSON", JSON.stringify([{ ...OLD, start_line: 11, end_line: 11 }]));
  fireEvent.click(within(form).getByRole("button", { name: "Run case" }));
  const result = await within(form).findByRole("region", { name: "Result" });
  return { result };
}

describe("Evals tab flows", () => {
  it("Details → Add as expectation → Save: nothing is sent before Save, then the list is read again", async () => {
    renderTab();
    const row = () => screen.getByRole("listitem", { name: "lost promise" });
    await screen.findByRole("listitem", { name: "lost promise" });
    expect(row()).toHaveTextContent("expected 1 finding");

    fireEvent.click(screen.getByRole("button", { name: /^Open the run of/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Add as expectation: Missing await" }));
    const form = await screen.findByRole("dialog", { name: "Eval case" });
    expect(await within(form).findByRole("group", { name: "Expectation 2" })).toBeInTheDocument();
    expect(changes()).toEqual([]);
    const before = reads("/agents/a1/evals");

    fireEvent.click(within(form).getByRole("button", { name: "Save" }));
    await advance(0);
    expect(changes()).toEqual([
      {
        method: "PUT",
        path: "/eval-cases/c1",
        body: expect.objectContaining({
          expected_output: [OLD, { type: "must_find", file: "src/a.ts", start_line: 11, end_line: 12 }],
        }),
      },
    ]);
    expect(reads("/agents/a1/evals")).toBeGreaterThan(before);
    expect(row()).toHaveTextContent("expected 2 findings");
    // The form is closed, the details under it stay open.
    expect(screen.queryByRole("dialog", { name: "Eval case" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Eval run of General Reviewer" })).toBeInTheDocument();
  });

  it("New case → Run case → the result, and the list and the heading follow without a reload", async () => {
    const { result } = await runNewCase();
    expect(within(result).getByRole("status")).toHaveTextContent("Running…");
    expect(changes().map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /agents/a1/eval-cases",
      "POST /eval-cases/c9/run",
    ]);
    // The saved case is in the list while its run goes on.
    expect(screen.getByRole("heading", { name: "Eval cases · 1 of 2 passed" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "hard-coded key" })).toHaveTextContent("Never run");

    caseRun = { ...caseRun!, status: "done", trials_finished: 1 };
    states.c9 = "passed";
    await advance(2100);
    expect(within(result).getByRole("status")).toHaveTextContent("Done");
    expect(within(result).getByText("Passed")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Eval cases · 2 of 2 passed" })).toBeInTheDocument();
    expect(screen.getByRole("listitem", { name: "hard-coded key" })).toHaveTextContent("Passed");
    expect(screen.getByRole("group", { name: "Case run: lost promise" })).toHaveTextContent("Done");
  });

  it("a read of the run that fails with 500 is tried again; a 404 says that the run is gone and stops", async () => {
    const { result } = await runNewCase();
    expect(within(result).getByRole("status")).toHaveTextContent("Running…");

    runReadStatus = 500;
    await advance(2100);
    await advance(1500); // the one retry
    expect(within(result).getByText("Couldn’t read the run. Trying again…")).toBeInTheDocument();
    expect(within(result).getByRole("status")).toHaveTextContent("Running…");

    runReadStatus = 404;
    await advance(2100);
    expect(within(result).getByRole("status")).toHaveTextContent("This run no longer exists.");
    expect(within(result).queryByText(/Trying again/)).not.toBeInTheDocument();
    const before = reads("/eval-runs/r9");
    await advance(10_000);
    expect(reads("/eval-runs/r9")).toBe(before);
    expect(screen.getByRole("button", { name: "Run case" })).toBeEnabled();
  });
});
