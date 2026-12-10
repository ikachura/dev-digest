/* useSmartDiff — fetches GET /pulls/:id/smart-diff through api.ts under the
   smartDiffKeys.detail(prId) key, and stays idle until the PR id is known. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { smartDiffKeys, useSmartDiff } from "./smart-diff";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, wrapper };
}

describe("useSmartDiff", () => {
  it("fetches the PR's smart diff and caches it under smartDiffKeys.detail", async () => {
    const body = { prId: "pr-1", groups: [{ role: "core", files: [{ path: "src/a.ts", findingLines: [3] }] }] };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { qc, wrapper } = setup();

    const { result } = renderHook(() => useSmartDiff("pr-1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toMatch(/\/pulls\/pr-1\/smart-diff$/);
    expect(result.current.data).toEqual(body);
    expect(qc.getQueryData(smartDiffKeys.detail("pr-1"))).toEqual(body);
  });

  it("does not fetch while the PR id is unknown", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { wrapper } = setup();

    const { result } = renderHook(() => useSmartDiff(null), { wrapper });

    expect(result.current.fetchStatus).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
