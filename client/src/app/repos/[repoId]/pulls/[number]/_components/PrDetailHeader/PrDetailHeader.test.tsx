import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrDetail } from "@devdigest/shared";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { PrDetailHeader } from "./PrDetailHeader";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PR = { number: 7, title: "Add a limit", author: "dana", branch: "b", base: "main", status: "open", files_count: 1 } as PrDetail;

it("SPEC-08 AC-17: links to the latest multi-agent run, and only when there is one", async () => {
  let latest: () => Response = () => new Response(JSON.stringify({ id: null }));
  const fetchMock = vi.fn(async (url: string) =>
    url.endsWith("/pulls/pr1/multi-agent-runs/latest") ? latest() : new Response("[]"),
  );
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <PrDetailHeader pr={PR} prId="pr1" repoId="r1" tab="overview" findingsCount={0} onSetTab={vi.fn()} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const link = () => screen.queryByRole("link", { name: "Latest multi-agent run" });
  const readAgain = () => act(() => qc.invalidateQueries({ queryKey: ["multi-agent"] }));
  await waitFor(() => expect(qc.isFetching()).toBe(0));
  expect(fetchMock).toHaveBeenCalled();
  expect(link()).not.toBeInTheDocument();

  latest = () => new Response(JSON.stringify({ id: "m2" }));
  await readAgain();
  await waitFor(() => expect(link()).toHaveAttribute("href", "/repos/r1/multi-agent/m2"));

  latest = () => new Response("{}", { status: 500 });
  await readAgain();
  await waitFor(() => expect(link()).not.toBeInTheDocument());
});
