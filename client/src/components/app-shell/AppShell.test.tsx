/* AppShell — `syncPulls={false}` keeps the frame from loading the PR list, which
   the API syncs from GitHub (SPEC-06 AC-42). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import { RepoProvider } from "@/lib/repo-context";
import shell from "../../../messages/en/shell.json";
import { AppShell } from "./AppShell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/agent-performance",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

const REPO = { id: "r1", full_name: "acme/api", default_branch: "main", last_polled_at: null };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function pullsRequests(ui: React.ReactElement) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    urls.push(new URL(url).pathname);
    return new Response(JSON.stringify(url.endsWith("/repos") ? [REPO] : []));
  });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ shell }}>
        <RepoProvider>{ui}</RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const count = () => urls.filter((u) => u === "/repos/r1/pulls").length;
  await act(() => vi.advanceTimersByTimeAsync(61_000));
  const afterMinute = count();
  await act(async () => {
    window.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByText("acme/api")).toBeInTheDocument(); // the active repo is known
  return { afterMinute, afterFocus: count() };
}

describe("AppShell", () => {
  it("syncPulls={false} never loads the PR list: not at first, not after a minute, not on focus", async () => {
    expect(await pullsRequests(<AppShell syncPulls={false}>content</AppShell>)).toEqual({
      afterMinute: 0,
      afterFocus: 0,
    });
  });

  it("loads and repeats it by default", async () => {
    expect(await pullsRequests(<AppShell>content</AppShell>)).toEqual({ afterMinute: 2, afterFocus: 3 });
  });
});
