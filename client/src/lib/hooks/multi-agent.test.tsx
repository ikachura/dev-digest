/* Reading a multi-agent run on a fake clock: every 2 s while an agent runs, never
   after the last one ended or the run is gone (SPEC-08 AC-21, AC-37). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLatestMultiAgentRun, useMultiAgentRun } from "./multi-agent";
import { useRunReview } from "./reviews";

type Answer = () => Response | Promise<Response>;
const run = (...statuses: string[]): Answer => () =>
  new Response(JSON.stringify({ id: "m1", columns: statuses.map((status) => ({ status })) }));
const failed = (status: number): Answer => () =>
  new Response(JSON.stringify({ error: { code: "x", message: "x" } }), { status });

let answer: Answer;
const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => answer());
let qc: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={qc}>{children}</QueryClientProvider>
);
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  // The defaults of the app (lib/providers.tsx).
  qc = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000, refetchOnWindowFocus: false } } });
});
afterEach(() => {
  cleanup();
  qc.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("useMultiAgentRun", () => {
  it("reads every 2 seconds while an agent runs, stops after the last one, and reads again when opened again", async () => {
    answer = run("running", "done");
    const view = renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await wait(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toMatch(/\/multi-agent-runs\/m1$/);
    await wait(1900);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await wait(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    answer = run("failed", "done");
    await wait(2000);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(view.result.current.data?.columns[0]!.status).toBe("failed");
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    view.unmount();
    renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await wait(0);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("a 404 is not repeated and ends the reading, also after an answer that said running", async () => {
    answer = run("running");
    const { result } = renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await wait(0);
    answer = failed(404);
    await wait(2000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await wait(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.error).toMatchObject({ status: 404 });
    expect(result.current.data?.columns[0]!.status).toBe("running");
  });

  it("goes on reading after another error", async () => {
    answer = run("running");
    const { result } = renderHook(() => useMultiAgentRun("m1"), { wrapper });
    await wait(0);
    answer = failed(500);
    await wait(6000);
    expect(result.current.isError).toBe(true);
    answer = run("done");
    await wait(4000);
    expect(result.current.isError).toBe(false);
    expect(result.current.data?.columns[0]!.status).toBe("done");
  });
});

it("useLatestMultiAgentRun asks for a repository or for a PR, and waits for the id", async () => {
  answer = () => new Response(JSON.stringify({ id: null }));
  renderHook(
    () => [useLatestMultiAgentRun({ repoId: "r1" }), useLatestMultiAgentRun({ prId: "p1" }), useLatestMultiAgentRun({ prId: null })],
    { wrapper },
  );
  await wait(0);
  expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
    "/repos/r1/multi-agent-runs/latest",
    "/pulls/p1/multi-agent-runs/latest",
  ]);
});

it("useRunReview sends only the chosen agents and marks what the launch changed as old", async () => {
  answer = () => new Response(JSON.stringify({ pr_id: "p1", runs: [], reviews: [], multi_agent_run_id: "m1" }));
  const changed = [["reviews", "p1"], ["pr-runs", "p1"], ["pr-active-runs", "p1"], ["multi-agent", "latest", { prId: "p1" }]];
  for (const key of [...changed, ["reviews", "p2"]]) qc.setQueryData(key, []);
  const { result } = renderHook(() => useRunReview(), { wrapper });
  await act(() => result.current.mutateAsync({ prId: "p1", agentIds: ["a1", "a2"] }));
  expect(fetchMock.mock.calls[0]![0]).toMatch(/\/pulls\/p1\/review$/);
  expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({ agentIds: ["a1", "a2"] });
  for (const key of changed) expect(qc.getQueryState(key)?.isInvalidated, key.join()).toBe(true);
  expect(qc.getQueryState(["reviews", "p2"])?.isInvalidated).toBe(false);
});
