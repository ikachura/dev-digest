/* useCiRuns / useRefreshCiRuns: reading again every 60 seconds (not in a hidden tab)
   and Refresh (SPEC-09 AC-32). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useCiRuns, useRefreshCiRuns } from "./ci-runs";

const urls: string[] = [];

beforeEach(() => {
  urls.length = 0;
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(url.replace("http://localhost:3001", ""));
    return new Response(JSON.stringify({ n: urls.length }));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function render(agentId: string | null) {
  const qc = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => ({ runs: useCiRuns(agentId, 50), refresh: useRefreshCiRuns() }), { wrapper });
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("useCiRuns", () => {
  it("asks again after 60 seconds, but not while the tab is hidden", async () => {
    render(null);
    await waitFor(() => expect(urls).toEqual(["/ci-runs?limit=50"]));
    await wait(50_000);
    expect(urls).toHaveLength(1);
    await wait(11_000);
    expect(urls).toHaveLength(2);

    vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await wait(180_000);
    expect(urls).toHaveLength(2);
  });

  it("Refresh sends refresh=true and shows that answer", async () => {
    const { result } = render("a1");
    await waitFor(() => expect(result.current.runs.data).toEqual({ n: 1 }));
    act(() => result.current.refresh.mutate({ agentId: "a1", limit: 50 }));
    await waitFor(() => expect(result.current.runs.data).toEqual({ n: 2 }));
    expect(urls).toEqual(["/ci-runs?agent_id=a1&limit=50", "/ci-runs?agent_id=a1&limit=50&refresh=true"]);
  });
});
