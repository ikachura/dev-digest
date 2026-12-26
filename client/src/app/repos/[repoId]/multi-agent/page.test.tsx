/* The menu address over the real hook; only `fetch` and the router are fakes (SPEC-08 AC-15). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../messages/en/prReview.json";
import { multiAgentKeys } from "@/lib/hooks/multi-agent";
import MultiAgentPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));

let answer: () => Response;
beforeEach(() => {
  router.replace.mockClear();
  answer = () => new Response(JSON.stringify({ id: "m2" }));
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(cachedId?: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (cachedId) qc.setQueryData(multiAgentKeys.latest({ repoId: "r1" }), { id: cachedId });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <MultiAgentPage />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("Multi-Agent Review menu address", () => {
  it("goes on to the latest run, never to a cached older one", async () => {
    show("m1");
    await waitFor(() => expect(router.replace).toHaveBeenCalled());
    expect(router.replace.mock.calls).toEqual([["/repos/r1/multi-agent/m2"]]);
  });

  it("goes on to Configure when there is no run; a failed read can be retried", async () => {
    answer = () => new Response(JSON.stringify({ error: { code: "internal", message: "boom" } }), { status: 500 });
    show("m1");
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(router.replace).not.toHaveBeenCalled();

    answer = () => new Response(JSON.stringify({ id: null }));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/repos/r1/multi-agent/configure"));
  });
});
