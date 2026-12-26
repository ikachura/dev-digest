/* useFindingAction — accept/dismiss must refresh the PR's reviews, its Smart Diff
   (file dots, group ● N come from it) and the multi-agent runs, which show the decision. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFindingAction } from "./reviews";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useFindingAction", () => {
  it.each(["accept", "dismiss"] as const)("posts %s and invalidates reviews + smart diff of that PR only, and multi-agent runs", async (action) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ finding: {} }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    qc.setQueryData(["reviews", "pr-1"], []);
    qc.setQueryData(["smart-diff", "pr-1"], {});
    qc.setQueryData(["smart-diff", "pr-2"], {});
    qc.setQueryData(["multi-agent", "run", "m1"], {});
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useFindingAction(), { wrapper });
    await result.current.mutateAsync({ findingId: "f1", action, prId: "pr-1" });

    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain(`/findings/f1/${action}`);
    expect(qc.getQueryState(["reviews", "pr-1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["smart-diff", "pr-1"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["smart-diff", "pr-2"])?.isInvalidated).toBe(false);
    expect(qc.getQueryState(["multi-agent", "run", "m1"])?.isInvalidated).toBe(true);
  });
});
