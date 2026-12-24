/* useBlastRadius — idle until the PR id is known AND the PR detail has settled
   (GET /pulls/:id rewrites the stored files), then GET /pulls/:id/blast cached
   per PR + head SHA. usePrHistory — the same gate; a failed read is neither cached
   as fresh nor allowed to replace a loaded list. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blastKeys, prHistoryKey, useBlastRadius, usePrHistory } from "./blast";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useBlastRadius", () => {
  it("sends no request until ready, then caches the map under blastKeys.detail", async () => {
    const body = { changed_symbols: [], downstream: [], summary: "" };
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(body), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );

    const { result, rerender } = renderHook(
      ({ prId, ready }: { prId: string | null; ready: boolean }) => useBlastRadius(prId, { headSha: "h1", ready }),
      { wrapper, initialProps: { prId: null as string | null, ready: true } },
    );
    rerender({ prId: "pr-1", ready: false });
    expect(result.current.fetchStatus).toBe("idle");
    expect(result.current.isPending).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    rerender({ prId: "pr-1", ready: true });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/pulls\/pr-1\/blast$/);
    expect(qc.getQueryData(blastKeys.detail("pr-1", "h1"))).toEqual(body);
  });
});

describe("usePrHistory", () => {
  const GOOD = { history: [], checked: 3, truncated: false, unavailable: null };
  const key = prHistoryKey("pr-1", "h1");

  function setup(first: unknown) {
    const api = { reply: first };
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(api.reply)));
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const mount = (ready = true) => renderHook(() => usePrHistory("pr-1", { headSha: "h1", ready }), { wrapper });
    return { api, fetchMock, qc, mount };
  }

  it("sends no request until the PR detail is ready", () => {
    const { fetchMock, mount } = setup(GOOD);
    expect(mount(false).result.current.fetchStatus).toBe("idle");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("asks again on the next visit after no token, not after a good answer", async () => {
    const { api, fetchMock, qc, mount } = setup({ history: [], unavailable: "no_token" });
    const first = mount();
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();

    api.reply = GOOD;
    const second = mount();
    await waitFor(() => expect(qc.getQueryData(key)).toEqual(GOOD));
    second.unmount();
    mount();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps a loaded list when a refetch cannot reach GitHub", async () => {
    const { api, fetchMock, mount } = setup(GOOD);
    const { result } = mount();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    api.reply = { history: [], unavailable: "github_error" };
    await result.current.refetch();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.data).toEqual(GOOD);
  });
});
