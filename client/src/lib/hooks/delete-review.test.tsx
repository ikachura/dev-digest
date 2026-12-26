/* useDeleteReview / useDeleteRun — deleting must refresh everything derived from the review:
   the PR's reviews, its run history, the multi-agent runs, and every cached PR list (even off-screen). */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useDeleteReview, useDeleteRun } from "./reviews";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 })),
  );
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe.each([
  ["useDeleteReview", useDeleteReview],
  ["useDeleteRun", useDeleteRun],
])("%s", (_name, useDelete) => {
  it("invalidates reviews + pr-runs for the PR and multi-agent runs, and refetches inactive PR lists", async () => {
    const { qc, wrapper } = setup();
    const pullsFn = vi.fn(async () => [{ number: 1 }]);
    await qc.prefetchQuery({ queryKey: ["pulls", "repo-1"], queryFn: pullsFn }); // inactive
    qc.setQueryData(["reviews", "pr-1"], []);
    qc.setQueryData(["pr-runs", "pr-1"], []);
    qc.setQueryData(["pr-runs", "pr-2"], []);
    qc.setQueryData(["multi-agent", "run", "m1"], {});

    const { result } = renderHook(() => useDelete("pr-1"), { wrapper });
    await result.current.mutateAsync("id-1");

    expect(qc.getQueryState(["reviews", "pr-1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["pr-runs", "pr-1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["pr-runs", "pr-2"])?.isInvalidated).toBe(false);
    expect(qc.getQueryState(["multi-agent", "run", "m1"])?.isInvalidated).toBe(true);
    await waitFor(() => expect(pullsFn).toHaveBeenCalledTimes(2));
  });
});
