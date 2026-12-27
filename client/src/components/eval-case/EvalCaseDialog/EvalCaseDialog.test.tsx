/* The case form (SPEC-11). Only `fetch` and the clock are fakes; the hooks are real. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseResult,
  EvalCaseView,
  EvalExpectation,
  EvalRunDetail,
  EvalRunRecord,
  Finding,
} from "@devdigest/shared";
import common from "../../../../messages/en/common.json";
import evalCase from "../../../../messages/en/evalCase.json";
import { EvalCaseDialog, type EvalCaseSource } from "..";

// New side of src/a.ts: lines 10 to 12.
const DIFF = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -10,2 +10,3 @@\n const a = 1;\n+const key = 'x';\n const b = 2;";
const EXPECTED: EvalExpectation = {
  type: "must_find",
  file: "src/a.ts",
  start_line: 11,
  end_line: 11,
  severity: "CRITICAL",
  category: "security",
  title: "Key in code",
};
const DRAFT: EvalCaseDraft = {
  finding_id: "f1",
  case_id: null,
  agent_id: "a1",
  decision: "accepted",
  diff_missing: false,
  name: "Key in code",
  input_diff: DIFF,
  input_meta: { title: "Add Stripe", description: "Payments" },
  expected_output: [EXPECTED],
};
const CASE: EvalCase = {
  id: "c1",
  agent_id: "a1",
  finding_id: null,
  name: "Saved case",
  input_diff: DIFF,
  input_meta: { title: "Add Stripe", description: null },
  expected_output: [EXPECTED],
  notes: "From PR 7",
};
const FOUND: Finding = {
  id: "x1",
  severity: "WARNING",
  category: "bug",
  title: "<b>Another</b> problem",
  file: "src/a.ts",
  start_line: 12,
  end_line: 12,
  rationale: "Because of **b**, see [the guide](docs/guide.md)",
  confidence: 0.8,
};
const result = (over: Partial<EvalCaseResult> = {}): EvalCaseResult => ({
  case: { case_id: "c1", content_key: "k", name: "Saved case", input_diff: DIFF, input_meta: CASE.input_meta, expected_output: [EXPECTED] },
  exists: true,
  state: "failed",
  passed_trials: 0,
  trials: [
    {
      trial: 1,
      status: "done",
      passed: false,
      expectations: ["missed"],
      findings: [{ finding: FOUND, match: "unlabelled" }],
      dropped: [{ finding: { ...FOUND, title: "Invented" }, reason: "line is not in the diff" }],
      error: null,
      duration_ms: 4200,
      cost_usd: 0.0123,
      cost_estimated: true,
      cost_incomplete: false,
    },
  ],
  ...over,
});
const view = (over: Partial<EvalCaseView> = {}): EvalCaseView => ({ case: CASE, last_result: null, ...over });
const runDetail = (over: Partial<EvalRunRecord>, cases: EvalCaseResult[]): EvalRunDetail => ({
  run: { id: "r1", status: "done", reason: null, error: null, ...over } as EvalRunRecord,
  config: {} as EvalRunDetail["config"],
  cases,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const problem = (status: number, code: string, details?: unknown) =>
  json({ error: { code, message: `server says ${code}`, details } }, status);
let answers: Record<string, () => Response>;
let sent: { call: string; body: unknown }[];
let qc: QueryClient;
const onClose = vi.fn();

/** Moves the clock, then lets requests that start one another be answered. */
async function wait(ms = 0) {
  await act(() => vi.advanceTimersByTimeAsync(ms));
  for (let i = 0; i < 5; i++) await act(() => vi.advanceTimersByTimeAsync(1));
}
const calls = (prefix: string) => sent.filter((r) => r.call.startsWith(prefix));
const changes = () => sent.filter((r) => !r.call.startsWith("GET"));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const row = (n: number) => within(screen.getByRole("group", { name: `Expectation ${n}` }));
const jsonField = () => field("Expected output as JSON");
const listInJson = () => JSON.parse(jsonField().value) as EvalExpectation[];

async function open(source: EvalCaseSource) {
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ common, evalCase }}>
        <EvalCaseDialog source={source} onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  await wait();
}

beforeEach(() => {
  vi.useFakeTimers();
  onClose.mockClear();
  sent = [];
  answers = {
    "GET /agents": () => json([{ id: "a1", name: "Security" }, { id: "a2", name: "General" }]),
    "GET /findings/f1/eval-draft": () => json(DRAFT),
    "GET /eval-cases/c1": () => json(view()),
    "POST /agents/a1/eval-cases": () => json({ ...CASE, id: "c1" }, 201),
    "PUT /eval-cases/c1": () => json(CASE),
    "POST /eval-cases/c1/run": () => json({ run_id: "r1" }, 201),
  };
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const call = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
      sent.push({ call, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return answers[call]?.() ?? problem(404, "not_found");
    }),
  );
});
afterEach(() => {
  cleanup();
  qc.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("from a finding", () => {
  it("AC-3, AC-4, AC-5: shows the filled form, sends nothing before Save, then saves the case with its finding", async () => {
    await open({ kind: "finding", findingId: "f1" });
    expect(field("Name").value).toBe("Key in code");
    expect(field("Agent").value).toBe("a1");
    expect(field("Diff").value).toBe(DIFF);
    expect(row(1).getByLabelText("Type")).toHaveValue("must_find");
    expect(row(1).getByLabelText("File")).toHaveValue("src/a.ts");
    expect(row(1).getByLabelText("First line")).toHaveValue("11");
    expect(row(1).getByLabelText("Severity")).toHaveValue("CRITICAL");
    expect(row(1).getByLabelText("Category")).toHaveValue("security");
    expect(row(1).getByLabelText("Title")).toHaveValue("Key in code");
    expect(screen.getByRole("note")).toHaveTextContent(/Check the lines/);
    expect(screen.queryByText(/does not prove/)).not.toBeInTheDocument();
    fireEvent.click(button("PR meta"));
    expect(field("PR title").value).toBe("Add Stripe");
    expect(field("PR description").value).toBe("Payments");
    expect(changes()).toEqual([]);

    fireEvent.click(button("Save"));
    await wait();
    expect(changes()).toEqual([
      {
        call: "POST /agents/a1/eval-cases",
        body: {
          name: "Key in code",
          input_diff: DIFF,
          input_meta: DRAFT.input_meta,
          expected_output: [EXPECTED],
          notes: null,
          finding_id: "f1",
        },
      },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("AC-5, AC-6, AC-7: dismissed, without an agent and without a diff", async () => {
    answers["GET /findings/f1/eval-draft"] = () =>
      json({
        ...DRAFT,
        decision: "dismissed",
        agent_id: null,
        diff_missing: true,
        input_diff: "",
        expected_output: [{ ...EXPECTED, type: "must_not_flag" }],
      });
    await open({ kind: "finding", findingId: "f1" });
    expect(row(1).getByLabelText("Type")).toHaveValue("must_not_flag");
    expect(screen.getByRole("note")).toHaveTextContent(/Check the lines.*does not prove/);
    expect(screen.getByText(/has no stored diff/)).toBeInTheDocument();
    expect(field("Diff").value).toBe("");
    expect(field("Agent").value).toBe("");
    expect(button("Save")).toBeDisabled();
    expect(button("Run case")).toBeDisabled();

    type("Agent", "a1");
    type("Diff", DIFF);
    expect(screen.queryByText(/has no stored diff/)).not.toBeInTheDocument();
    expect(button("Save")).toBeEnabled();
  });

  it("P9: opens the case the finding already has, also when a save finds it too late", async () => {
    answers["GET /findings/f1/eval-draft"] = () => json({ ...DRAFT, case_id: "c1" });
    await open({ kind: "finding", findingId: "f1" });
    expect(field("Name").value).toBe("Saved case");

    cleanup();
    qc.clear();
    answers["GET /findings/f1/eval-draft"] = () => json(DRAFT);
    answers["POST /agents/a1/eval-cases"] = () => problem(409, "finding_has_case", { case_id: "c1" });
    await open({ kind: "finding", findingId: "f1" });
    fireEvent.click(button("Save"));
    await wait();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button("Open that case"));
    await wait();
    expect(field("Name").value).toBe("Saved case");
  });
});

describe("new and saved cases", () => {
  it("AC-10, AC-11, AC-12, AC-13: an empty form with the agent; rows and JSON follow each other", async () => {
    await open({ kind: "new", agentId: "a2" });
    expect(screen.getByRole("dialog", { name: "New eval case" })).toBeInTheDocument();
    expect(field("Agent").value).toBe("a2");
    for (const name of ["Name", "Diff", "Notes (not sent to the model)"]) expect(field(name).value).toBe("");
    expect(jsonField().value).toBe("[]");
    expect(screen.getByText("empty []")).toBeInTheDocument();
    expect(screen.getByText(/any finding is wrong/)).toBeInTheDocument();

    fireEvent.click(button("Finding skeleton"));
    expect(screen.queryByText("empty []")).not.toBeInTheDocument();
    expect(screen.getByText("invalid JSON")).toBeInTheDocument(); // the lines are empty
    expect(button("Save")).toBeDisabled();
    // Typed in the JSON while the lines are still empty: it reaches the row, and the next row edit keeps it.
    type("Expected output as JSON", jsonField().value.replace("must_find", "must_not_flag"));
    expect(row(1).getByLabelText("Type")).toHaveValue("must_not_flag");
    fireEvent.change(row(1).getByLabelText("Title"), { target: { value: "x" } });
    expect(JSON.parse(jsonField().value)).toEqual([
      { type: "must_not_flag", file: "", start_line: null, end_line: null, title: "x" },
    ]);
    fireEvent.change(row(1).getByLabelText("Title"), { target: { value: "" } });
    fireEvent.change(row(1).getByLabelText("Type"), { target: { value: "must_find" } });
    fireEvent.change(row(1).getByLabelText("File"), { target: { value: "src/a.ts" } });
    fireEvent.change(row(1).getByLabelText("First line"), { target: { value: "10" } });
    fireEvent.change(row(1).getByLabelText("Last line"), { target: { value: "12" } });
    fireEvent.change(row(1).getByLabelText("Severity"), { target: { value: "WARNING" } });
    expect(screen.getByText("valid JSON")).toBeInTheDocument();
    expect(listInJson()).toEqual([{ type: "must_find", file: "src/a.ts", start_line: 10, end_line: 12, severity: "WARNING" }]);
    fireEvent.change(row(1).getByLabelText("Severity"), { target: { value: "" } });
    expect(listInJson()[0]).not.toHaveProperty("severity");

    type("Expected output as JSON", JSON.stringify([EXPECTED, { ...EXPECTED, start_line: 12, end_line: 12 }]));
    expect(row(2).getByLabelText("First line")).toHaveValue("12");
    type("Expected output as JSON", "[{");
    expect(screen.getByText("invalid JSON")).toBeInTheDocument();
    expect(screen.getByText(/not JSON/)).toBeInTheDocument();
    expect(row(2).getByLabelText("First line")).toHaveValue("12");
    expect(button("Save")).toBeDisabled();
    expect(button("Run case")).toBeDisabled();
    // A change in the rows would overwrite the text that is being typed.
    for (const text of ["[{", "{}", '[{"type": "maybe"}]']) {
      type("Expected output as JSON", text);
      expect(row(2).getByLabelText("First line")).toBeDisabled();
      expect(row(2).getByLabelText("Type")).toBeDisabled();
      expect(button("Remove expectation 1")).toBeDisabled();
      expect(button("Finding skeleton")).toBeDisabled();
      expect(button("Finding skeleton")).toHaveAccessibleDescription(/cannot be changed until the JSON is correct/);
      expect(jsonField().value).toBe(text);
    }

    type("Expected output as JSON", JSON.stringify([EXPECTED, { ...EXPECTED, start_line: 12, end_line: 12 }]));
    fireEvent.click(button("Remove expectation 1"));
    expect(listInJson()).toEqual([{ ...EXPECTED, start_line: 12, end_line: 12 }]);
    expect(button("Finding skeleton")).toHaveFocus();
    expect(changes()).toEqual([]);
  });

  it("AC-10, AC-17: a saved case has its agent as text and its last result; Save changes it", async () => {
    answers["GET /eval-cases/c1"] = () =>
      json(view({ last_result: { run_id: "r0", ran_at: "2026-12-26T10:00:00Z", changed: true, result: result() } }));
    await open({ kind: "case", caseId: "c1" });
    expect(screen.queryByRole("combobox", { name: "Agent" })).not.toBeInTheDocument();
    expect(screen.getByText("Security")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Last result" })).getByText("changed since last run")).toBeInTheDocument();

    type("Name", "Better name");
    fireEvent.click(button("Save"));
    await wait();
    expect(changes()).toEqual([{ call: "PUT /eval-cases/c1", body: expect.objectContaining({ name: "Better name", notes: "From PR 7" }) }]);
    expect(changes()[0]!.body).not.toHaveProperty("finding_id");
  });

  it("opens with what the server has now, not with a cached older answer", async () => {
    qc.setQueryData(["evals", "case", "c1"], view({ case: { ...CASE, name: "Old name" } }));
    await open({ kind: "case", caseId: "c1" });
    expect(field("Name").value).toBe("Saved case");
  });

  it("AC-55: `add` brings one more must_find row and sends nothing", async () => {
    await open({ kind: "case", caseId: "c1", add: { file: "src/a.ts", start_line: 12, end_line: 12 } });
    expect(listInJson()).toEqual([EXPECTED, { type: "must_find", file: "src/a.ts", start_line: 12, end_line: 12 }]);
    expect(changes()).toEqual([]);
  });

  it("a failed load can be repeated; a deleted case is not found", async () => {
    answers["GET /eval-cases/c1"] = () => problem(500, "internal");
    await open({ kind: "case", caseId: "c1" });
    await wait(1100);
    expect(screen.getByText("Couldn’t load the case")).toBeInTheDocument();
    answers["GET /eval-cases/c1"] = () => json(view());
    fireEvent.click(button("Retry"));
    await wait();
    expect(field("Name").value).toBe("Saved case");

    cleanup();
    qc.clear();
    await open({ kind: "case", caseId: "gone" });
    expect(screen.getByText("Not found")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });
});

describe("AC-14: a case with a problem is not sent", () => {
  const list = (...rows: Partial<EvalExpectation>[]) => JSON.stringify(rows.map((r) => ({ ...EXPECTED, ...r })));
  it.each([
    ["Name", " ", "The case needs a name."],
    ["Diff", "x".repeat(64 * 1024 + 1), "The diff is larger than 64 KB."],
    ["Diff", "just text", /no file with a hunk/],
    ["Diff", "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,5 @@", /header does not fit/],
    ["Diff", "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +2147483648 @@\n+x", /header does not fit/],
    ["Notes (not sent to the model)", "a\0b", /cannot be stored/],
    ["Expected output as JSON", list(...Array.from({ length: 21 }, () => ({}))), "A case can have at most 20 expectations."],
    ["Expected output as JSON", list({ start_line: 12, end_line: 11 }), "The first line is after the last line."],
    ["Expected output as JSON", list({ start_line: 88, end_line: 91 }), /not on the new side/],
    ["Expected output as JSON", list({}, { type: "must_not_flag", start_line: 10 }), /share a line/],
  ])("%s, reason %#", async (name, value, text) => {
    await open({ kind: "finding", findingId: "f1" });
    type(name, value);
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    for (const action of ["Save", "Run case"]) {
      fireEvent.click(button(action));
      await wait();
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("alert")).toHaveTextContent("The case was not saved");
    expect(changes()).toEqual([]);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows the problems of a 422 answer in the same places, until the next change", async () => {
    answers["PUT /eval-cases/c1"] = () => problem(422, "invalid_eval_case", { problems: [{ code: "outside_diff", index: 0 }] });
    await open({ kind: "case", caseId: "c1" });
    fireEvent.click(button("Save"));
    await wait();
    expect(row(1).getByText(/not on the new side/)).toBeInTheDocument();
    type("Name", "Other");
    expect(screen.queryByText(/not on the new side/)).not.toBeInTheDocument();
  });

  it("AC-15: names the limit of cases", async () => {
    answers["POST /agents/a1/eval-cases"] = () => problem(409, "eval_case_limit");
    await open({ kind: "finding", findingId: "f1" });
    fireEvent.click(button("Save"));
    await wait();
    expect(screen.getByRole("alert")).toHaveTextContent("at most 50 cases");
    expect(button("Save")).toBeEnabled();
  });
});

describe("keyboard and screen readers", () => {
  /** jsdom keeps the focus on a disabled button, a browser does not. */
  const expectFocusOn = (name: string) => {
    expect(button(name)).toHaveFocus();
    expect(button(name)).toBeEnabled();
  };
  const pressTwice = (name: string) => {
    button(name).focus();
    fireEvent.click(button(name));
    fireEvent.click(button(name));
  };

  it("Save keeps the focus while it is busy and after a refusal, and sends once", async () => {
    answers["PUT /eval-cases/c1"] = () => problem(500, "internal");
    await open({ kind: "case", caseId: "c1" });
    pressTwice("Save");
    expectFocusOn("Save");
    expect(button("Save")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button("Run case"));
    await wait();
    expect(changes()).toHaveLength(1);
    expectFocusOn("Save");
    expect(button("Save")).not.toHaveAttribute("aria-disabled");
  });

  it("Run case keeps the focus from the click to the end of the run, and starts one run", async () => {
    answers["GET /eval-runs/r1"] = () => json(runDetail({ status: "running" }, []));
    await open({ kind: "case", caseId: "c1" });
    pressTwice("Run case");
    expectFocusOn("Run case");
    await wait();
    expectFocusOn("Running…");
    expect(button("Running…")).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button("Running…"));
    await wait();
    expect(changes().map((c) => c.call)).toEqual(["PUT /eval-cases/c1", "POST /eval-cases/c1/run"]);
    answers["GET /eval-runs/r1"] = () => json(runDetail({}, [result()]));
    await wait(2100);
    expectFocusOn("Run case");
    expect(button("Run case")).not.toHaveAttribute("aria-disabled");
  });

  it("the diff names its problems and the missing stored diff", async () => {
    answers["GET /findings/f1/eval-draft"] = () => json({ ...DRAFT, diff_missing: true, input_diff: "" });
    await open({ kind: "finding", findingId: "f1" });
    expect(field("Diff")).toHaveAccessibleDescription(/has no stored diff/);
    expect(field("Diff")).not.toHaveAttribute("aria-invalid");
    fireEvent.click(button("Save"));
    expect(field("Diff")).toHaveAccessibleDescription(/has no stored diff.*no file with a hunk/);
    expect(field("Diff")).toHaveAttribute("aria-invalid", "true");
    type("Diff", DIFF);
    expect(field("Diff")).not.toHaveAttribute("aria-invalid");
    expect(field("Diff")).not.toHaveAttribute("aria-describedby");
  });

  it("the JSON field and the line fields name their problems", async () => {
    await open({ kind: "case", caseId: "c1" });
    expect(jsonField()).not.toHaveAttribute("aria-invalid");
    type("Expected output as JSON", "[{");
    expect(jsonField()).toHaveAttribute("aria-invalid", "true");
    expect(jsonField()).toHaveAccessibleDescription(/not JSON/);

    type("Expected output as JSON", JSON.stringify(Array.from({ length: 21 }, () => EXPECTED)));
    fireEvent.click(button("Save"));
    expect(jsonField()).toHaveAttribute("aria-invalid", "true");
    expect(jsonField()).toHaveAccessibleDescription(/at most 20 expectations/);

    type("Expected output as JSON", JSON.stringify([EXPECTED, { ...EXPECTED, start_line: 88, end_line: 91 }]));
    const line = (n: number, name: string) => row(n).getByLabelText(name);
    for (const name of ["First line", "Last line"]) {
      expect(line(1, name)).not.toHaveAttribute("aria-invalid");
      expect(line(2, name)).toHaveAttribute("aria-invalid", "true");
      expect(line(2, name)).toHaveAccessibleDescription(/not on the new side/);
    }
    fireEvent.change(line(1, "Last line"), { target: { value: "" } });
    expect(line(1, "Last line")).toHaveAttribute("aria-invalid", "true");
    expect(line(1, "Last line")).toHaveAccessibleDescription(/\[0\]\.end_line/);
    expect(line(1, "First line")).not.toHaveAttribute("aria-invalid");
  });

  it("the input tabs say which one is selected", async () => {
    await open({ kind: "case", caseId: "c1" });
    expect(button("Diff")).toHaveAttribute("aria-pressed", "true");
    expect(button("PR meta")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button("PR meta"));
    expect(button("Diff")).toHaveAttribute("aria-pressed", "false");
    expect(button("PR meta")).toHaveAttribute("aria-pressed", "true");
  });
});

describe("Run case (AC-19)", () => {
  it("saves, runs once, reads every 2 seconds and shows the result of the run's own copy", async () => {
    answers["GET /eval-runs/r1"] = () => json(runDetail({ status: "running" }, []));
    await open({ kind: "finding", findingId: "f1" });
    fireEvent.click(button("Run case"));
    fireEvent.click(button("Run case")); // a double click
    expect(button("Save")).toHaveAttribute("aria-disabled", "true"); // it would make a second case
    await wait();
    expect(changes().map((c) => c.call)).toEqual(["POST /agents/a1/eval-cases", "POST /eval-cases/c1/run"]);
    const panel = within(screen.getByRole("region", { name: "Result" }));
    expect(panel.getByRole("status")).toHaveTextContent("Running…");
    expect(button("Running…")).toHaveAttribute("aria-disabled", "true");
    // The rows are changed after the launch: the result keeps the expectations of the run.
    type("Expected output as JSON", "[]");

    const reads = () => calls("GET /eval-runs/r1").length;
    const before = reads();
    answers["GET /eval-runs/r1"] = () => json(runDetail({}, [result()]));
    await wait(1900);
    expect(reads()).toBe(before);
    await wait(200);
    expect(reads()).toBe(before + 1);
    expect(within(panel.getByRole("list", { name: "Expected" })).getByRole("listitem")).toHaveTextContent(
      /^must find src\/a\.ts:11 Key in code — missed$/,
    );
    const returned = within(panel.getByRole("list", { name: "Returned findings" })).getByRole("listitem");
    expect(returned).toHaveTextContent(/<b>Another<\/b> problem src\/a\.ts:12 — not labelled/);
    expect(within(returned).getByText("b").tagName).toBe("STRONG");
    // A relative link of the model would open a page of this app that does not exist.
    expect(within(returned).queryByRole("link")).not.toBeInTheDocument();
    expect(panel.getByRole("list", { name: "Dropped citations" })).toHaveTextContent("line is not in the diff");
    expect(panel.getByText("4.2s · ~$0.0123")).toBeInTheDocument();
    expect(panel.getByText("Failed")).toBeInTheDocument();
    await wait(10_000);
    expect(reads()).toBe(before + 1);
    expect(button("Run case")).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("brings the started run and its result into view", async () => {
    const seen: (string | null)[] = [];
    // jsdom has no layout and no scrollIntoView
    Element.prototype.scrollIntoView = function () {
      seen.push(this.textContent);
    };
    try {
      answers["GET /eval-runs/r1"] = () => json(runDetail({ status: "running" }, []));
      await open({ kind: "finding", findingId: "f1" });
      fireEvent.click(button("Run case"));
      await wait();
      expect(seen).toHaveLength(1);
      answers["GET /eval-runs/r1"] = () => json(runDetail({}, [result()]));
      await wait(2100);
      expect(seen).toHaveLength(2);
      expect(seen[1]).toContain("Done");
      await wait(10_000);
      // only the start and the end: a user who scrolls away is left alone
      expect(seen).toHaveLength(2);

      answers["GET /eval-runs/r1"] = () => json(runDetail({ status: "running" }, []));
      answers["POST /eval-cases/c1/run"] = () => json({ run_id: "r2" }, 201);
      answers["GET /eval-runs/r2"] = () => json(runDetail({ id: "r2", status: "running" }, []));
      fireEvent.click(button("Run case"));
      await wait();
      expect(seen).toHaveLength(3);
      screen.getByRole("textbox", { name: "Expected output as JSON" }).focus();
      answers["GET /eval-runs/r2"] = () => json(runDetail({ id: "r2" }, [result()]));
      await wait(2100);
      // somebody types: the field must not move away
      expect(seen).toHaveLength(3);
    } finally {
      delete (Element.prototype as Partial<Element>).scrollIntoView;
    }
  });

  it("a failed save starts no run", async () => {
    answers["POST /agents/a1/eval-cases"] = () => problem(500, "internal");
    await open({ kind: "finding", findingId: "f1" });
    fireEvent.click(button("Run case"));
    await wait();
    expect(changes().map((c) => c.call)).toEqual(["POST /agents/a1/eval-cases"]);
    expect(screen.getByRole("alert")).toHaveTextContent("The case was not saved: server says internal");
  });

  it.each([
    ["run_in_progress", /another eval run of this agent is in progress/],
    ["no_api_key", /no API key/],
  ])("P8: a run refused with %s leaves a saved case, and the next Save changes it", async (reason, text) => {
    answers["POST /eval-cases/c1/run"] = () => problem(409, "eval_run_refused", { reason });
    await open({ kind: "finding", findingId: "f1" });
    fireEvent.click(button("Run case"));
    await wait();
    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.queryByRole("combobox", { name: "Agent" })).not.toBeInTheDocument();
    fireEvent.click(button("Save"));
    await wait();
    expect(changes().map((c) => c.call)).toEqual([
      "POST /agents/a1/eval-cases",
      "POST /eval-cases/c1/run",
      "PUT /eval-cases/c1",
    ]);
  });

  it("shows why a run failed", async () => {
    const trial = { ...result().trials[0]!, status: "failed" as const, error: "429 <i>slow down</i>", cost_usd: null };
    answers["GET /eval-runs/r1"] = () =>
      json(runDetail({ status: "failed", reason: "trials_failed" }, [result({ state: "incomplete", trials: [trial] })]));
    await open({ kind: "case", caseId: "c1" });
    fireEvent.click(button("Run case"));
    await wait();
    expect(screen.getByText("Run failed")).toBeInTheDocument();
    expect(screen.getByText("The review ended with an error.")).toBeInTheDocument();
    expect(screen.getByText("429 <i>slow down</i>")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Expected" })).not.toBeInTheDocument();
  });
});

describe("closing", () => {
  it("closes at once without changes, and asks first with unsaved ones", async () => {
    await open({ kind: "case", caseId: "c1" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    type("Name", "Changed");
    button("Cancel").focus();
    fireEvent.keyDown(window, { key: "Escape" });
    const ask = () => screen.getByRole("dialog", { name: "Discard the changes?" });
    expect(ask()).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" }); // only the question closes
    expect(screen.queryByRole("dialog", { name: "Discard the changes?" })).not.toBeInTheDocument();
    expect(field("Name").value).toBe("Changed");
    expect(button("Cancel")).toHaveFocus();
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(button("Cancel"));
    fireEvent.click(within(ask()).getByRole("button", { name: "Discard" }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(changes()).toEqual([]);
  });
});
