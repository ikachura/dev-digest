/* Both statistics hooks: opening a view always reads again, and a request that was
   still running when the view closed is never reused (SPEC-06 AC-43). */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useAgentPerformance, useAgentStats } from "@/lib/hooks/agent-performance";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const HOOKS: [string, () => { data: unknown }, RegExp][] = [
  ["useAgentPerformance", () => useAgentPerformance({ kind: "1d" }), /\/agents\/performance\?period=1d$/],
  ["useAgentStats", () => useAgentStats("a1", { kind: "1d" }), /\/agents\/a1\/stats\?period=1d$/],
];

describe.each(HOOKS)("%s", (_name, useHook, url) => {
  it("drops a request that was still running when the view closed", async () => {
    const answers: ((runs: number) => void)[] = [];
    const fetchMock = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((resolve, reject) => {
          answers.push((runs) => resolve(new Response(JSON.stringify({ runs }))));
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const first = renderHook(useHook, { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]![0]).toMatch(url);
    first.unmount();

    const seen: unknown[] = [];
    const second = renderHook(
      () => {
        const query = useHook();
        seen.push(query.data);
        return query;
      },
      { wrapper },
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    answers[0]!(1);
    answers[1]!(2);
    await waitFor(() => expect(second.result.current.data).toEqual({ runs: 2 }));
    expect(seen).not.toContainEqual({ runs: 1 });
    second.unmount();

    // Fresh by the app's staleTime, and still read again.
    renderHook(useHook, { wrapper });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });
});
