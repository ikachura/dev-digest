import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EvalAgentView, EvalRunRecord } from "@devdigest/shared";
import { run } from "./test-fixtures";
import { useFollowedRun } from "./useFollowedRun";

/** The answer of GET /eval-runs/:id, by run id. */
const details = vi.hoisted(() => new Map<string, unknown>());
/** Runs that a later read did not find any more; their last data stays in the cache. */
const gone = vi.hoisted(() => new Set<string>());
vi.mock("@/lib/hooks/eval-runs", () => ({
  isNotFound: (err: unknown) => err === "404",
  useStartedEvalRun: (id: string | null) => ({
    data: id ? details.get(id) : undefined,
    error: id && gone.has(id) ? "404" : null,
  }),
}));

const at = (hour: number) => `2026-01-15T${String(hour).padStart(2, "0")}:00:00.000Z`;
const view = (running: EvalRunRecord | null, runs: EvalRunRecord[]) => ({ running, runs }) as unknown as EvalAgentView;
const follow = (first: EvalAgentView) =>
  renderHook((props: { view: EvalAgentView }) => useFollowedRun(props.view), { initialProps: { view: first } });

describe("useFollowedRun", () => {
  beforeEach(() => {
    details.clear();
    gone.clear();
  });

  it("gives way to a full run that began after the ended case run", () => {
    const caseRun = run({ id: "c1", kind: "case", status: "failed", ran_at: at(10) });
    details.set("c1", { run: caseRun, cases: [] });
    const { result, rerender } = follow(view(null, [run({ id: "r1", ran_at: at(9) })]));
    act(() => result.current.followCaseRun("c1"));
    // the case run is newer than the full one, so its end is the news
    expect([result.current.run?.id, result.current.endedCaseRun?.run.id]).toEqual(["c1", "c1"]);

    rerender({ view: view(null, [run({ id: "r2", status: "failed", ran_at: at(11) }), run({ id: "r1", ran_at: at(9) })]) });
    // a full run that nobody saw running replaces the outcome of the case run
    expect([result.current.run?.id, result.current.endedCaseRun]).toEqual(["r2", null]);
  });

  it("a deleted case run is not shown as running, although its last data says so", () => {
    details.set("c1", { run: run({ id: "c1", kind: "case", status: "running", ran_at: at(10) }), cases: [] });
    const now = view(null, [run({ id: "r1", ran_at: at(9) })]);
    const { result, rerender } = follow(now);
    act(() => result.current.followCaseRun("c1"));
    expect(result.current.run?.status).toBe("running");

    gone.add("c1");
    rerender({ view: now });
    expect([result.current.run, result.current.endedCaseRun]).toEqual([null, null]);
  });

  it("does not let an older run stand for one that ended outside the period", () => {
    const old = run({ id: "r1", status: "done", ran_at: at(9) });
    const { result, rerender } = follow(view(run({ id: "r2", status: "running", ran_at: at(11) }), [old]));
    rerender({ view: view(null, [old]) });
    // "Done" of r1 would be announced as the end of r2
    expect(result.current.run).toBeNull();

    rerender({ view: view(null, [run({ id: "r2", status: "failed", ran_at: at(11) }), old]) });
    // with a period that holds it, the run itself is shown again
    expect(result.current.run?.id).toBe("r2");
  });
});
