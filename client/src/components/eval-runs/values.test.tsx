/* Values of eval runs: the table, cards, costs, the banner (SPEC-11 AC-39, AC-43 to AC-45, AC-51, AC-53). */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import {
  EvalNotes,
  EvalRunTable,
  MetricCards,
  MetricValue,
  RecallSparkline,
  RegressionBanner,
  RunCost,
  refusalOf,
} from ".";
import { formatCostChange, formatPoints } from "./format";
import { TestApp, point, run } from "./test-fixtures";

afterEach(cleanup);

function textOf(ui: React.ReactElement): string {
  cleanup();
  return render(ui, { wrapper: TestApp }).container.textContent!;
}

/** Column name → text, for each row. */
function rowsOf(table: HTMLElement): Record<string, string>[] {
  const [head, ...rows] = within(table).getAllByRole("row");
  const names = within(head!).getAllByRole("columnheader").map((h) => h.textContent!);
  return rows.map((row) => Object.fromEntries([...row.children].map((cell, i) => [names[i]!, cell.textContent!])));
}

describe("EvalRunTable", () => {
  it("shows every value of a run in each status, with the reason, — and incomplete", () => {
    const none = { score: null, trials_total: 30 };
    const runs = [
      run({ id: "r5", ...none, status: "running", trials_finished: 12, trials_failed: 1, cost_usd: null }),
      run({ id: "r4", ...none, status: "failed", reason: "failures_in_a_row", trials_finished: 0, trials_failed: 4 }),
      run({ id: "r3", ...none, status: "cancelled", reason: "cancelled", trials_finished: 5 }),
      run({ id: "r2", status: "partial", reason: "cost_limit", trials_finished: 20 }),
      run({ id: "r1", model: "<b>model</b>" }),
    ];
    render(<EvalRunTable runs={runs} withAgent />, { wrapper: TestApp });
    const rows = rowsOf(screen.getByRole("table", { name: "Eval runs" }));
    expect(rows[4]).toEqual({
      Time: "Dec 1, 2026, 12:00 PM",
      Agent: "General Reviewer",
      Status: "Done",
      Model: "<b>model</b>",
      "Prompt version": "v6",
      "Dataset version": "v3",
      Trials: "3",
      Recall: "83.3%80.0% to 90.0%",
      Precision: "75.0%70.0% to 80.0%",
      "Grounding pass rate": "—",
      "Dropped citations": "2",
      "Passed cases": "8 of 10",
      Cost: "$0.0123",
    });
    expect(rows[3]).toMatchObject({
      Status: "PartialThe cost limit of the run was reached",
      Recall: "83.3%80.0% to 90.0%incomplete",
      "Passed cases": "8 of 10incomplete",
      Trials: "320 of 30 finished",
    });
    const noScore = { Recall: "—", Precision: "—", "Grounding pass rate": "—", "Passed cases": "—" };
    expect(rows[2]).toMatchObject({ ...noScore, Status: "CancelledStopped by the user", Cost: "$0.0123" });
    expect(rows[1]).toMatchObject({
      ...noScore,
      Status: "Failed3 failures in a row",
      Trials: "30 of 30 finished, 4 failed",
    });
    expect(rows[0]).toMatchObject({ ...noScore, Status: "Running", Trials: "312 of 30 finished, 1 failed", Cost: "—" });
    // The numbers come before what is long: they are visible without scrolling.
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Time",
      "Agent",
      "Status",
      "Recall",
      "Precision",
      "Grounding pass rate",
      "Dropped citations",
      "Passed cases",
      "Cost",
      "Trials",
      "Prompt version",
      "Dataset version",
      "Model",
    ]);
    expect(screen.getAllByTitle("General Reviewer")).toHaveLength(5);
    expect(screen.getByRole("columnheader", { name: "Grounding pass rate" })).toHaveAccessibleDescription(
      /A valid citation does not prove that the finding is right/,
    );
  });
});

describe("values", () => {
  it("MetricValue and RunCost: spread only when there is one, ~ and the trials without a cost", () => {
    expect(textOf(<MetricValue value={1} spread={null} />)).toBe("100.0%");
    expect(textOf(<MetricValue value={0.5} spread={[0.4, 0.6]} />)).toBe("50.0%40.0% to 60.0%");
    expect(textOf(<MetricValue value={null} incomplete />)).toBe("—");
    expect(textOf(<RunCost run={{ cost_usd: 0.5, cost_estimated: true, trials_without_cost: 1 }} />)).toBe(
      "~$0.50001 trial without a known cost",
    );
    expect(textOf(<RunCost run={{ cost_usd: null, cost_estimated: false, trials_without_cost: 3 }} />)).toBe(
      "—3 trials without a known cost",
    );
  });

  it("changes keep their sign, and one that rounds to zero has none", () => {
    expect([0.05, -0.1667, 0, -0.0004].map(formatPoints)).toEqual(["+5.0", "−16.7", "0.0", "0.0"]);
    expect(formatCostChange(-0.0031, true)).toBe("~−$0.0031");
  });

  it("MetricCards: value, change or —, the line as text, dropped citations and the hint", () => {
    const trend = [point(), point({ run_id: "r2", recall: null }), point({ run_id: "r3", recall: 0.9 })];
    const delta = { recall: -0.1667, precision: 0.05, citation_accuracy: null, cost_usd: null };
    render(<MetricCards current={run()} delta={delta} trend={trend} />, { wrapper: TestApp });
    const recall = screen.getByRole("group", { name: "Recall" });
    expect(recall).toHaveTextContent("83.3%");
    expect(recall).toHaveTextContent("−16.7 points");
    expect(recall).toHaveTextContent("Recall of the shown runs, oldest first: 80.0%, 90.0%");
    expect(screen.getByRole("group", { name: "Precision" })).toHaveTextContent("+5.0 points");
    const grounding = screen.getByRole("group", { name: "Grounding pass rate" });
    expect(grounding).toHaveTextContent("Change from the earlier comparable run: —");
    expect(grounding).toHaveTextContent("2 dropped citations");
    expect(grounding).toHaveAccessibleDescription("A valid citation does not prove that the finding is right.");
  });

  it("RecallSparkline draws a line only from two values on", () => {
    expect(textOf(<RecallSparkline values={[0.5]} />)).toBe("");
    expect(textOf(<RecallSparkline values={[0.5, 1]} />)).toBe("Recall of the last runs, oldest first: 50.0%, 100.0%");
  });

  it("RegressionBanner has the metrics, points, versions and cases, and no cause", () => {
    const alert = {
      metrics: [
        { metric: "recall" as const, points: 2 },
        { metric: "citation_accuracy" as const, points: 16.66 },
      ],
      from_version: 6,
      to_version: 7,
      cases: ["lost promise", "<i>null check</i>"],
    };
    expect(textOf(<RegressionBanner alert={alert} />)).toBe(
      "The latest run is worse than the earlier comparable run" +
        "Recall is 2.0 points lower.Grounding pass rate is 16.7 points lower." +
        "Prompt versions: v6 → v7.Passed before and failed now:lost promise<i>null check</i>",
    );
  });

  it("EvalNotes names what is not sent and where the cost is not counted", () => {
    const text = textOf(<EvalNotes />);
    expect(text).toMatch(/does not send PR intent, linked specs, attached documents, callers, the repo map or the rank note/);
    expect(text).toMatch(/not included in Agent Performance/);
  });

  it("refusalOf reads only the refusals of a launch", () => {
    const error = (code: string, reason: unknown) => new ApiError("x", 409, code, { reason });
    expect(refusalOf(error("eval_run_refused", "no_api_key"))).toBe("no_api_key");
    expect(refusalOf(error("eval_run_refused", "other"))).toBeNull();
    expect(refusalOf(error("conflict", "no_cases"))).toBeNull();
    expect(refusalOf(new Error("x"))).toBeNull();
  });
});

