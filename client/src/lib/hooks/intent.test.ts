/* useIntent / useRegenerateIntent — which request each hook sends, when the GET
   is skipped, that Regenerate replaces the cached intent without a second GET,
   and that invalidating intentKeys.detail(prId) (what the PR page does after a
   run finishes, AC15) refetches only that PR's intent. Only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrIntentRecord, PrIntentResponse } from "@devdigest/shared";
import { intentKeys, useIntent, useRegenerateIntent } from "./intent";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const record = (intent: string, prId = "pr1"): PrIntentRecord => ({
  pr_id: prId,
  intent,
  in_scope: [],
  out_of_scope: [],
});

const response = (intent: string, prId = "pr1"): PrIntentResponse => ({
  intent: record(intent, prId),
  state: "fresh",
  error: null,
});

type Call = { method: string; url: string; body: unknown };
type Handler = (method: string, url: string) => Response;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

function setup(handler: Handler) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body });
      return handler(method, url);
    }),
  );
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client: qc }, children);
  return { qc, wrapper, calls };
}

describe("useIntent", () => {
  it("GETs /pulls/:id/intent, and invalidating that PR's key refetches only it", async () => {
    let version = 1;
    const { qc, wrapper, calls } = setup((_m, url) =>
      json(response(`v${version}`, url.includes("/pulls/pr2/") ? "pr2" : "pr1")),
    );

    const { result } = renderHook(
      () => ({ one: useIntent("pr1"), two: useIntent("pr2") }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.one.data?.intent?.intent).toBe("v1"));
    await waitFor(() => expect(result.current.two.data?.intent?.pr_id).toBe("pr2"));
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ method: "GET", url: expect.stringMatching(/\/pulls\/pr1\/intent$/) });

    version = 2;
    await act(() => qc.invalidateQueries({ queryKey: intentKeys.detail("pr1") }));
    await waitFor(() => expect(result.current.one.data?.intent?.intent).toBe("v2"));
    expect(calls.filter((c) => c.url.includes("/pulls/pr1/"))).toHaveLength(2);
    expect(calls.filter((c) => c.url.includes("/pulls/pr2/"))).toHaveLength(1);
  });

  it("sends no request without a PR id or when disabled", async () => {
    const { wrapper, calls } = setup(() => json(response("x")));
    const { result } = renderHook(
      () => ({ none: useIntent(null), off: useIntent("pr1", { enabled: false }) }),
      { wrapper },
    );
    // Give React Query a tick to (not) start a fetch.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(calls).toHaveLength(0);
    expect(result.current.none.fetchStatus).toBe("idle");
    expect(result.current.off.fetchStatus).toBe("idle");
    expect(result.current.none.data).toBeUndefined();
  });
});

describe("useRegenerateIntent", () => {
  it("POSTs regenerate (no body) and replaces the cached intent without a second GET", async () => {
    const { wrapper, calls } = setup((method) =>
      method === "POST" ? json(response("regenerated")) : json(response("cached")),
    );
    const { result } = renderHook(
      () => ({ q: useIntent("pr1"), regen: useRegenerateIntent("pr1") }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.q.data?.intent?.intent).toBe("cached"));

    await act(() => result.current.regen.mutateAsync());

    await waitFor(() => expect(result.current.q.data?.intent?.intent).toBe("regenerated"));
    const post = calls.find((c) => c.method === "POST");
    expect(post?.url).toMatch(/\/pulls\/pr1\/intent\/regenerate$/);
    expect(post?.body).toBeUndefined();
    expect(calls.filter((c) => c.method === "GET")).toHaveLength(1);
  });

  it("keeps the cached intent when the regenerate request fails", async () => {
    const { wrapper } = setup((method) =>
      method === "POST"
        ? json({ error: { code: "rate_limited", message: "Too many regenerates" } }, 429)
        : json(response("cached")),
    );
    const { result } = renderHook(
      () => ({ q: useIntent("pr1"), regen: useRegenerateIntent("pr1") }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.q.data?.intent?.intent).toBe("cached"));

    await act(async () => {
      await expect(result.current.regen.mutateAsync()).rejects.toThrow("Too many regenerates");
    });
    await waitFor(() => expect(result.current.regen.isError).toBe(true));
    expect(result.current.q.data?.intent?.intent).toBe("cached");
  });
});
