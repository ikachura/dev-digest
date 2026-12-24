/* IndexNotice inside the real card — the no-index state, when the Rebuild button
   is offered (D16), and every outcome of a rebuild: map refreshed, enqueue failed
   (error or a degraded 202), still incomplete, no result in 150 s. A rebuild also
   survives a hidden browser tab and an unmounted card. Fake timers;
   only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import blast from "../../../../../../../../../../../../messages/en/blast.json";
import { BlastCard } from "../../BlastCard";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const NO_INDEX: BlastRadius = {
  changed_symbols: [],
  downstream: [],
  summary: "",
  changed_files: 3,
  totals: null,
  file_facts: [],
  degraded: true,
  reason: "no_data",
  indexed_sha: null,
};
const PARTIAL: BlastRadius = {
  ...NO_INDEX,
  changed_symbols: [{ name: "a", file: "a.ts", kind: "function" }],
  downstream: [{ symbol: "a", callers: [{ name: "b", file: "b.ts", line: 2 }], endpoints_affected: [], crons_affected: [] }],
  totals: { symbols: 1, callers: 1, endpoints: 0, crons: 0 },
  reason: "index_partial",
  indexed_sha: "abcdef0123",
};
const FULL: BlastRadius = { ...PARTIAL, degraded: false, reason: null };

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const tick = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

/** A fake API whose map and index state the test can change while it runs. */
async function setup(first: BlastRadius, { hasClone = true, cards = 1, resync = () => json({ status: "accepted", jobId: "j" }, 202) } = {}) {
  const server = { map: first, state: { status: "partial", updatedAt: "t0" } };
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/history")) return json({ history: [], checked: 0, truncated: false, unavailable: null });
      calls.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      if (url.endsWith("/resync")) return resync();
      return json(url.endsWith("/index-state") ? server.state : server.map);
    }),
  );
  // Like the app: a map stays "fresh" for 30 s, so a remount alone does not refetch it.
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const mount = (cards = 1) =>
    render(
      <QueryClientProvider client={qc}>
        <NextIntlClientProvider locale="en" messages={{ blast }}>
          {Array.from({ length: cards }, (_, i) => (
            <BlastCard
              key={i}
              prId={`pr${i + 1}`}
              repoId="r1"
              repoFullName="acme/api"
              headSha="h"
              filesReady
              hasClone={hasClone}
            />
          ))}
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
  const view = mount(cards);
  await tick(10);
  return { server, calls, mount, view };
}

const rebuild = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Rebuild index" }));
  await tick(10);
};
const polls = (calls: string[]) => calls.filter((c) => c === "GET /repos/r1/index-state").length;

describe("IndexNotice", () => {
  it("rebuilds a missing index and shows the fresh map when the index row changes", async () => {
    const { server, calls } = await setup(NO_INDEX);
    expect(screen.getByText("No index")).toBeInTheDocument();
    expect(screen.getByText(/not indexed, so the impact is unknown/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();

    await rebuild();
    expect(calls).toContain("POST /repos/r1/resync");
    expect(screen.getByRole("button", { name: "Rebuilding…" })).toBeDisabled();
    await tick(5_000);
    expect(screen.getByRole("button", { name: "Rebuilding…" })).toBeInTheDocument();

    server.state = { status: "full", updatedAt: "t1" };
    server.map = FULL;
    await tick(2_000);
    expect(screen.getByRole("button", { name: /^a\(\)/ })).toBeInTheDocument();
    expect(screen.queryByText("No index")).not.toBeInTheDocument();
  });

  it("says the index is still incomplete, keeps the map and stops polling", async () => {
    const { server, calls } = await setup(PARTIAL);
    await rebuild();
    server.state = { status: "partial", updatedAt: "t1" };
    await tick(2_000);
    expect(screen.getByRole("status")).toHaveTextContent("Rebuild finished, but the index is still incomplete.");
    expect(screen.getByRole("button", { name: /^a\(\)/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rebuild index" })).toBeEnabled();
    const after = polls(calls);
    await tick(10_000);
    expect(polls(calls)).toBe(after);
  });

  it("gives up after 150 seconds without a result", async () => {
    const { calls } = await setup(PARTIAL);
    await rebuild();
    await tick(149_000);
    expect(screen.getByRole("button", { name: "Rebuilding…" })).toBeInTheDocument();
    await tick(2_000);
    expect(screen.getByRole("status")).toHaveTextContent(/^No result yet/);
    const after = polls(calls);
    await tick(10_000);
    expect(polls(calls)).toBe(after);
  });

  it("sees the result while the browser tab is hidden", async () => {
    const { server } = await setup(PARTIAL);
    await rebuild();
    act(() => focusManager.setFocused(false));
    await tick(5_000);
    server.state = { status: "full", updatedAt: "t1" };
    server.map = FULL;
    await tick(200_000);
    expect(screen.queryByText("Index incomplete")).not.toBeInTheDocument();
    expect(screen.queryByText(/^No result yet/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^a\(\)/ })).toBeInTheDocument();
  });

  it("checks once more before giving up when the timers were frozen", async () => {
    const { server } = await setup(PARTIAL);
    await rebuild();
    // The laptop slept past the deadline and the rebuild finished meanwhile.
    server.state = { status: "full", updatedAt: "t1" };
    server.map = FULL;
    vi.setSystemTime(Date.now() + 600_000);
    await tick(2_000);
    expect(screen.queryByText("Index incomplete")).not.toBeInTheDocument();
    expect(screen.queryByText(/^No result yet/)).not.toBeInTheDocument();
  });

  it("keeps running across a remount, with the deadline of the original start", async () => {
    const { server, view, mount, calls } = await setup(NO_INDEX);
    await rebuild();
    await tick(100_000);
    view.unmount();
    // The half-built index already answers with a part of the map.
    server.map = PARTIAL;
    server.state = { status: "partial", updatedAt: "t0" };
    mount();
    await tick(10);
    expect(screen.getByText("Index incomplete")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rebuilding…" })).toBeDisabled();
    await tick(48_000);
    expect(screen.getByRole("button", { name: "Rebuilding…" })).toBeInTheDocument();
    await tick(4_000);
    expect(screen.getByRole("status")).toHaveTextContent(/^No result yet/);
    expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  });

  it("shows a fresh map after a rebuild that finished while the card was unmounted", async () => {
    const { server, view, mount } = await setup(PARTIAL);
    await rebuild();
    view.unmount();
    server.state = { status: "full", updatedAt: "t1" };
    server.map = FULL;
    await tick(5_000);
    mount();
    await tick(10);
    expect(screen.getByRole("button", { name: /^a\(\)/ })).toBeInTheDocument();
    expect(screen.queryByText("Index incomplete")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Rebuild/ })).not.toBeInTheDocument();
  });

  it("shares one rebuild between two cards of a repo and refreshes each map once", async () => {
    const { server, calls } = await setup(PARTIAL, { cards: 2 });
    fireEvent.click(screen.getAllByRole("button", { name: "Rebuild index" })[0]!);
    await tick(10);
    expect(screen.getAllByRole("button", { name: "Rebuilding…" })).toHaveLength(2);
    const maps = () => calls.filter((c) => c.endsWith("/blast")).length;
    const before = maps();
    server.state = { status: "full", updatedAt: "t1" };
    server.map = FULL;
    await tick(5_000);
    expect(screen.queryByText("Index incomplete")).not.toBeInTheDocument();
    expect(maps()).toBe(before + 2);
  });

  it.each([
    ["an error", () => json({ error: { message: "boom" } }, 500)],
    ["a degraded 202", () => json({ status: "accepted", degraded: true, reason: "no_handler" }, 202)],
  ])("reports a rebuild that did not start: %s", async (_name, resync) => {
    await setup(PARTIAL, { resync });
    await rebuild();
    expect(screen.getByRole("status")).toHaveTextContent("Could not start the rebuild.");
    expect(screen.getByRole("button", { name: "Rebuild index" })).toBeEnabled();
  });

  it("offers no button without a clone or when a rebuild cannot help", async () => {
    await setup(NO_INDEX, { hasClone: false });
    expect(screen.getByText(/There is no local copy of this repository/)).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    cleanup();

    for (const [reason, text] of [
      ["flag_off", /REPO_INTEL_ENABLED/],
      ["repo_too_large", /too large to index/],
    ] as const) {
      await setup({ ...NO_INDEX, reason });
      expect(screen.getByText(text)).toBeInTheDocument();
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      cleanup();
    }
  });
});
