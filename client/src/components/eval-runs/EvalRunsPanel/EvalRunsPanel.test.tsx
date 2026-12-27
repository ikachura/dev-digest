/* The history of one agent: paging, details and comparison (SPEC-11 AC-51, AC-54, AC-55, AC-60 to AC-65). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { EvalComparison, EvalRunDetail } from "@devdigest/shared";
import { notify } from "@/lib/toast";
import { EvalRunsPanel } from ".";
import { TestApp, caseResult, comparison, config, day, finding, run, side, trial, view } from "../test-fixtures";

let detail: EvalRunDetail;
let compared: EvalComparison;
let made: { status: number; body: unknown };
const answerRequest = async (url: string, _init?: RequestInit) => {
  const { pathname } = new URL(url);
  if (pathname.endsWith("/make-current")) return new Response(JSON.stringify(made.body), { status: made.status });
  return new Response(JSON.stringify(pathname === "/eval-runs/compare" ? compared : detail));
};
const fetchMock = vi.fn(answerRequest);
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === "POST").map(([url]) => new URL(url).pathname);

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(answerRequest);
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const runs = [
  run({ id: "r4", ran_at: day(4), status: "cancelled", score: null }),
  run({ id: "r3", ran_at: day(3), status: "partial" }),
  run({ id: "r2", ran_at: day(2) }),
  run({ id: "r1", ran_at: day(1) }),
];
const show = (onAddExpectation = vi.fn()) =>
  render(<EvalRunsPanel view={view({ runs })} onAddExpectation={onAddExpectation} />, { wrapper: TestApp });
const box = (n: number) => screen.getByRole("checkbox", { name: `Select the run of Dec ${n}, 2026, 12:00 PM` });
const compareButton = () => screen.getByRole("button", { name: "Compare" });

describe("history", () => {
  it("shows 20 runs, then 20 more", () => {
    const many = Array.from({ length: 41 }, (_, i) => run({ id: `r${i}` }));
    render(<EvalRunsPanel view={view({ runs: many })} onAddExpectation={vi.fn()} />, { wrapper: TestApp });
    const count = () => screen.getAllByRole("rowheader").length;
    expect(count()).toBe(20);
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(count()).toBe(40);
    const last = screen.getByRole("button", { name: "Show more" });
    last.focus();
    fireEvent.click(last);
    expect(count()).toBe(41);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    // The button is gone: the focus goes to the first new run.
    expect(within(screen.getAllByRole("row")[41]!).getByRole("checkbox")).toHaveFocus();
  });

  it("does not take the focus from another element when the last page comes", () => {
    const many = (n: number) => view({ runs: Array.from({ length: n }, (_, i) => run({ id: `r${i}` })) });
    const { rerender } = render(<EvalRunsPanel view={many(21)} onAddExpectation={vi.fn()} />, { wrapper: TestApp });
    screen.getByRole("button", { name: "Show more" }).focus();
    const other = screen.getAllByRole("checkbox")[0]!;
    other.focus();
    rerender(<EvalRunsPanel view={many(20)} onAddExpectation={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(other).toHaveFocus();
  });
});

describe("details", () => {
  const expected = [
    { type: "must_find" as const, file: "src/a.ts", start_line: 10, end_line: 12 },
    { type: "must_find" as const, file: "src/b.ts", start_line: 5, end_line: 5 },
    { type: "must_not_flag" as const, file: "src/c.ts", start_line: 1, end_line: 2 },
  ];
  const first = trial({
    passed: false,
    expectations: ["found", "missed", "flagged"],
    findings: [
      { finding: finding(), match: "correct" },
      { finding: finding({ title: "Bad name", file: "src/c.ts", start_line: 1, end_line: 1 }), match: "wrong" },
      {
        finding: finding({ title: "<img src=x onerror=alert(1)>", file: "src/d.ts", start_line: 9, end_line: 7, rationale: "<script>x</script> ![i](http://evil.test/p.png)" }),
        match: "unlabelled",
      },
    ],
    dropped: [{ finding: finding({ title: "Ghost", start_line: 900, end_line: 900 }), reason: "lines are not in the diff" }],
  });

  it("shows what happened in each trial; an unlabelled finding goes to the form of the case", async () => {
    const live = caseResult({ state: "incomplete", passed_trials: 0 });
    detail = {
      run: run({ id: "r3", status: "partial", reason: "trials_failed", error: "402 no credits", trials: 3 }),
      config: config({ skills: [{ id: "s1", name: "async rules", text: "Await all." }] }),
      cases: [
        {
          ...live,
          case: { ...live.case, name: "<b>lost promise</b>", expected_output: expected },
          trials: [
            first,
            trial({ trial: 2, status: "failed", passed: null, error: "Provider: 402", cost_incomplete: true }),
            trial({ trial: 3, status: "waiting", passed: null, duration_ms: null, cost_usd: null }),
          ],
        },
        caseResult({
          case: { ...live.case, case_id: "c2", name: "deleted case" },
          exists: false,
          trials: [trial({ findings: [{ finding: finding(), match: "unlabelled" }] })],
        }),
      ],
    };
    const onAdd = vi.fn();
    show(onAdd);
    fireEvent.click(screen.getByRole("button", { name: "Open the run of Dec 3, 2026, 12:00 PM" }));
    const drawer = await screen.findByRole("dialog", { name: "Eval run of General Reviewer" });
    expect(within(drawer).getByText("402 no credits")).toBeInTheDocument();
    expect(within(drawer).getByText("Some trials failed")).toBeInTheDocument();
    expect(within(drawer).getByText(/You review code/)).toBeInTheDocument();
    expect(within(drawer).getByText("Skill: async rules")).toBeInTheDocument();

    const card = within(drawer).getByRole("article", { name: "<b>lost promise</b>" });
    expect(card).toHaveTextContent("Incomplete 0/3");
    const one = within(card).getByRole("region", { name: "Trial 1" });
    const items = (name: string) =>
      within(within(one).getByRole("list", { name })).getAllByRole("listitem").map((li) => li.textContent);
    expect(items("Expectations")).toEqual(["src/a.ts:10-12 found", "src/b.ts:5 missed", "src/c.ts:1-2 wrongly flagged"]);
    expect(items("Returned findings").map((text) => text!.replace(/Explanation.*/s, ""))).toEqual([
      "correctMissing awaitsrc/a.ts:10-12",
      "wrongBad namesrc/c.ts:1",
      "unlabelled<img src=x onerror=alert(1)>src/d.ts:9-7Add as expectation",
    ]);
    expect(items("Dropped citations")[0]).toMatch(/^Ghostsrc\/a\.ts:900lines are not in the diff/);
    expect(document.querySelector("img, script")).toBeNull();
    const two = within(card).getByRole("region", { name: "Trial 2" });
    expect(two).toHaveTextContent("Trial 2: ended with an error8.2s · $0.0041 (a part of the cost is not known)Provider: 402");
    expect(within(card).getByRole("region", { name: "Trial 3" })).toHaveTextContent(/^Trial 3: not started$/);

    // The deleted case has an unlabelled finding too, but no action.
    expect(within(drawer).getByRole("article", { name: "deleted case" })).toHaveTextContent("unlabelledMissing await");
    const add = within(drawer).getAllByRole("button", { name: /^Add as expectation/ });
    expect(add).toHaveLength(1);
    fireEvent.click(add[0]!);
    expect(onAdd).toHaveBeenCalledWith("c1", { file: "src/d.ts", start_line: 7, end_line: 9 });
    expect(posts()).toEqual([]);
  });
});

describe("comparison", () => {
  const open = async (data: EvalComparison) => {
    compared = data;
    show();
    fireEvent.click(box(2));
    fireEvent.click(box(1));
    fireEvent.click(compareButton());
    const drawer = await screen.findByRole("dialog", { name: "Comparison of two runs" });
    await within(drawer).findByRole("table", { name: "Values" });
    return drawer;
  };
  const cells = (drawer: HTMLElement, name: string) =>
    [...within(within(drawer).getByRole("table", { name: "Values" })).getByRole("rowheader", { name }).parentElement!.children]
      .slice(1)
      .map((cell) => cell.textContent);

  it("Compare needs exactly two runs that are done or partial, and asks for the older one first", async () => {
    show();
    expect(box(4)).toBeDisabled();
    expect(compareButton()).toBeDisabled();
    fireEvent.click(box(3));
    expect(compareButton()).toBeDisabled();
    fireEvent.click(box(2));
    fireEvent.click(box(1));
    expect(compareButton()).toBeDisabled();
    expect(compareButton()).toHaveAccessibleDescription(/Selected: 3\./);
    fireEvent.click(box(2));
    compared = comparison();
    fireEvent.click(compareButton());
    await screen.findByRole("dialog");
    const { searchParams } = new URL(fetchMock.mock.calls[0]![0]);
    expect([searchParams.get("a"), searchParams.get("b")]).toEqual(["r1", "r3"]);
  });

  it("shows both values and the changes of comparable runs", async () => {
    const drawer = await open(comparison());
    expect(within(drawer).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(drawer).getAllByRole("columnheader").slice(1, 4).map((h) => h.textContent)).toEqual([
      "Older runDec 1, 2026, 12:00 PM",
      "Newer runDec 2, 2026, 12:00 PM",
      "Change",
    ]);
    expect(cells(drawer, "Recall")[2]).toBe("−16.7 points");
    expect(cells(drawer, "Precision")[2]).toBe("+5.0 points");
    expect(cells(drawer, "Grounding pass rate")).toEqual(["—", "—", "—"]);
    expect(cells(drawer, "Cost")).toEqual(["$0.0123", "$0.0123", "+$0.0020"]);
    expect(cells(drawer, "Prompt version")).toEqual(["v6", "v7", ""]);
    for (const name of ["Passed cases", "Model", "Dataset version", "Trials"]) {
      expect(cells(drawer, name)[0]).not.toBe("");
    }
    expect(within(drawer).getByText("The configurations are the same.")).toBeInTheDocument();
  });

  it("marks the change of the cost when a part of it is not known in one of the runs", async () => {
    const data = comparison();
    data.right.run.trials_without_cost = 2;
    const drawer = await open(data);
    expect(cells(drawer, "Cost")).toEqual([
      "$0.0123",
      "$0.01232 trials without a known cost",
      "+$0.0020Known costs only",
    ]);
    expect(cells(drawer, "Recall")[2]).toBe("−16.7 points");
  });

  it("warns first and shows no changes for runs that cannot be compared", async () => {
    const base = comparison({ reasons: ["dataset", "scoring", "incomplete"] });
    base.right.run.dataset_version = 4;
    // A delta that must not be shown even if it arrives.
    const drawer = await open(base);
    expect(within(drawer).getByRole("alert")).toHaveTextContent(
      "Different case sets (v3 → v4).Different scoring rules.A run is incomplete.These runs cannot be compared, so no changes are shown.",
    );
    expect(within(drawer).queryByRole("columnheader", { name: "Change" })).not.toBeInTheDocument();
    expect(cells(drawer, "Recall")).toEqual(["83.3%80.0% to 90.0%", "83.3%80.0% to 90.0%"]);
    expect(drawer).not.toHaveTextContent("points");
  });

  it("shows the lines of the prompt, each change of a skill, and 'skills changed'", async () => {
    const drawer = await open(
      comparison({
        left: side({ config: config({ system_prompt: "Keep\nOld <b>rule</b>", model: "m1" }) }),
        right: side({ run: run({ id: "r2" }), config: config({ system_prompt: "Keep\nNew rule", model: "m2" }) }),
        changed_fields: ["model", "system_prompt"],
        skill_changes: [
          { name: "a", change: "added" },
          { name: "b", change: "removed" },
          { name: "c", change: "moved" },
          { name: "d", change: "text" },
        ],
        only_skills_changed: true,
      }),
    );
    const changes = within(drawer).getByRole("region", { name: "Changes of the configuration" });
    expect(changes).toHaveTextContent("Model: m1 → m2");
    expect(changes).toHaveTextContent("skills changed. The prompt version is the same in both runs.");
    expect([...within(changes).getByLabelText("Lines of the system prompt").children].map((l) => l.textContent)).toEqual([
      "  Keep",
      "- Old <b>rule</b>",
      "+ New rule",
    ]);
    expect(within(changes).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "a: added",
      "b: removed",
      "c: moved",
      "d: text changed",
    ]);
  });

  it("lists every case; the filter for changed ones is off at first", async () => {
    const passed = { state: "passed" as const, passed_trials: 3 };
    const failed = { state: "failed" as const, passed_trials: 2 };
    const drawer = await open(
      comparison({
        cases: [
          { name: "same", left: passed, right: passed, changed: false, in_both: true },
          { name: "worse", left: passed, right: failed, changed: true, in_both: true },
          { name: "new", left: null, right: failed, changed: false, in_both: false },
        ],
      }),
    );
    const rows = () =>
      within(within(drawer).getByRole("table", { name: "Cases" }))
        .getAllByRole("row")
        .slice(1)
        .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows()).toEqual([
      ["same", "Passed 3/3", "Passed 3/3", ""],
      ["worse", "Passed 3/3", "Failed 2/3", "changed"],
      ["new", "—", "Failed 2/3", "not in both"],
    ]);
    const filter = within(drawer).getByRole("checkbox", { name: "Changed cases only" });
    expect(filter).not.toBeChecked();
    fireEvent.click(filter);
    expect(rows().map((row) => row[0])).toEqual(["worse"]);
  });

  it("announces that no case has changed in a region that was there before", async () => {
    const passed = { state: "passed" as const, passed_trials: 3 };
    const drawer = await open(
      comparison({ cases: [{ name: "same", left: passed, right: passed, changed: false, in_both: true }] }),
    );
    const region = within(drawer).getByRole("status");
    expect(region).toBeEmptyDOMElement();
    fireEvent.click(within(drawer).getByRole("checkbox", { name: "Changed cases only" }));
    expect(region).toBeInTheDocument();
    expect(region).not.toBeEmptyDOMElement();
  });

  it("'Make vN current' only for a run that differs, and nothing is sent before the confirmation", async () => {
    const skills = [{ id: "s1", name: "async rules", text: "x" }];
    const drawer = await open(
      comparison({
        left: side({ differs_from_agent: true, skills_differ_from_agent: true, config: config({ skills }) }),
        right: side({ run: run({ id: "r2", agent_version: 7 }), skills_differ_from_agent: true }),
      }),
    );
    const make = within(drawer).getAllByRole("button", { name: /^Make v/ });
    expect(make.map((b) => b.textContent)).toEqual(["Make v6 current"]);
    make[0]!.focus();
    fireEvent.click(make[0]!);
    const dialog = screen.getByRole("dialog", { name: "Make v6 current?" });
    expect(dialog).toHaveTextContent("provider, model, strategy and system prompt");
    expect(dialog).toHaveTextContent("Skills are not changed.");
    expect(dialog).toHaveTextContent("async rules");
    expect(posts()).toEqual([]);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(make[0]).toHaveFocus());
    expect(posts()).toEqual([]);

    fireEvent.click(make[0]!);
    made = { status: 500, body: { error: { code: "x", message: "database is away" } } };
    const confirm = () => screen.getByRole("button", { name: "Make v6 current" });
    fireEvent.click(confirm());
    expect(await screen.findByText("database is away")).toBeInTheDocument();
    const success = vi.spyOn(notify, "success");
    made = { status: 200, body: { id: "a1", version: 8 } };
    compared = comparison();
    fireEvent.click(confirm());
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Make v6 current?" })).not.toBeInTheDocument());
    expect(posts()).toEqual(["/eval-runs/r1/make-current", "/eval-runs/r1/make-current"]);
    // Read again: the run is now what the agent has.
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Make v/ })).not.toBeInTheDocument());
    // Said also when the button and its dialog are gone after that read.
    expect(success.mock.calls).toEqual([["Saved as version v8 of the agent."]]);
  });

  it("says that the version was saved although the reads after it hang", async () => {
    const success = vi.spyOn(notify, "success");
    made = { status: 200, body: { id: "a1", version: 8 } };
    const drawer = await open(comparison({ left: side({ differs_from_agent: true }) }));
    fireEvent.click(within(drawer).getByRole("button", { name: /^Make v6/ }));
    fetchMock.mockImplementation((url: string) =>
      url.endsWith("/make-current")
        ? Promise.resolve(new Response(JSON.stringify(made.body)))
        : new Promise<Response>(() => {}),
    );
    fireEvent.click(screen.getByRole("button", { name: "Make v6 current" }));
    await waitFor(() => expect(success).toHaveBeenCalledWith("Saved as version v8 of the agent."));
    expect(screen.queryByRole("dialog", { name: "Make v6 current?" })).not.toBeInTheDocument();
  });

  it("the note about skills is shown only for the side whose skills differ", async () => {
    const drawer = await open(
      comparison({
        left: side({ differs_from_agent: true }),
        right: side({ run: run({ id: "r2", agent_version: 7 }), differs_from_agent: true, skills_differ_from_agent: true }),
      }),
    );
    const [older, newer] = within(drawer).getAllByRole("button", { name: /^Make v/ });
    fireEvent.click(older!);
    expect(screen.getByRole("dialog", { name: "Make v6 current?" })).not.toHaveTextContent("Skills");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(newer!);
    expect(screen.getByRole("dialog", { name: "Make v7 current?" })).toHaveTextContent("this run had none");
  });
});
