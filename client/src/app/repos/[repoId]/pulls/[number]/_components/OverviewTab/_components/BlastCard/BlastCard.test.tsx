/* BlastCard — every state of the card (loading, load error, no files, no symbols,
   no callers, full map, incomplete index with the map; the no-index state is in
   IndexNotice.test.tsx), GitHub links pinned to the indexed commit, the size
   limits of the tree, and the graph view. Real QueryClient + hooks; only `fetch`
   is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import { blastKeys } from "@/lib/hooks/blast";
import blast from "../../../../../../../../../../messages/en/blast.json";
import { BlastCard } from "./BlastCard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SHA = "720e62c1ba91890c08c6029bc86441f61c8a5b48";
const MAP: BlastRadius = {
  changed_symbols: [
    { name: "rateLimit", file: "src/middleware/ratelimit.ts", kind: "function" },
    { name: "Bucket", file: "src/middleware/ratelimit.ts", kind: "class" },
    { name: "Bucket", file: "src/jobs/bucket.ts", kind: "class" },
    { name: "RateLimitOptions", file: "src/middleware/ratelimit.ts", kind: "interface" },
  ],
  downstream: [
    {
      symbol: "rateLimit",
      callers: [
        { name: "publicRouter", file: "src/api/public/index.ts", line: 23 },
        { name: "app", file: "server.ts", line: 88 },
      ],
      callers_total: 2,
      endpoints_affected: ["GET /api/public/items", "POST /api/public/webhooks"],
      crons_affected: [],
    },
    {
      symbol: "Bucket",
      callers: [{ name: "cleanup", file: "src/jobs/reset.ts", line: 8 }],
      callers_total: 1,
      endpoints_affected: [],
      crons_affected: ["0 3 * * *"],
    },
  ],
  summary: "",
  changed_files: 2,
  totals: { symbols: 4, callers: 3, endpoints: 2, crons: 1 },
  file_facts: [
    { file: "src/api/public/index.ts", endpoints: ["GET /api/public/items", "POST /api/public/webhooks"], crons: [] },
    { file: "src/jobs/reset.ts", endpoints: [], crons: ["0 3 * * *"] },
  ],
  degraded: false,
  reason: null,
  indexed_sha: SHA,
};

const NO_HISTORY = { history: [], checked: 0, truncated: false, unavailable: null };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

function setup(handler: () => Response | Promise<Response>, props: { repoFullName?: string | null } = {}) {
  const fetchMock = vi.fn(async (_url: string) => handler());
  // Prior PRs have their own route and tests (PriorPulls.test.tsx).
  vi.stubGlobal("fetch", (url: string) =>
    url.endsWith("/history") ? Promise.resolve(json(NO_HISTORY)) : fetchMock(url),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <BlastCard prId="pr1" repoId="r1" repoFullName="acme/api" headSha="head1" filesReady hasClone {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { qc, fetchMock };
}

const symbolRow = (name: RegExp) => screen.getByRole("button", { name });

describe("BlastCard", () => {
  it("shows loading, then totals, the tree with chips and links to the indexed commit", async () => {
    let release: (r: Response) => void = () => {};
    setup(() => new Promise<Response>((res) => (release = res)));
    expect(screen.getByText("Reading the impact map…").closest("[role=status]")).toBeInTheDocument();
    release(json(MAP));

    const stats = await screen.findByRole("list", { name: "Blast radius summary" });
    expect(within(stats).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "4 symbols",
      "3 callers",
      "2 endpoints",
      "1 cron",
    ]);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    const link = screen.getByRole("link", { name: "Open src/api/public/index.ts:23 on GitHub" });
    expect(link).toHaveAttribute("href", `https://github.com/acme/api/blob/${SHA}/src/api/public/index.ts#L23`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveTextContent("src/api/public/index.ts:23");

    // Endpoints and crons are separate lists.
    const endpoints = screen.getByRole("list", { name: "Affected endpoints" });
    expect(within(endpoints).getAllByRole("listitem")).toHaveLength(2);
    expect(within(screen.getByRole("list", { name: "Affected crons and jobs" })).getByText("0 3 * * *")).toBeVisible();

    // Parentheses only for callables; a name declared in two files lists both.
    const row = symbolRow(/^rateLimit\(\) 2 callers$/);
    expect(symbolRow(/^Bucket 1 caller$/)).toBeInTheDocument();
    expect(screen.getByText("Declared in src/middleware/ratelimit.ts, src/jobs/bucket.ts")).toBeInTheDocument();

    fireEvent.click(row);
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(link).not.toBeInTheDocument();

    const uncalled = screen.getByRole("button", { name: "1 symbol without callers" });
    fireEvent.click(uncalled);
    expect(screen.getByRole("list", { name: "1 symbol without callers" })).toHaveTextContent("RateLimitOptions");
    expect(screen.getByText(/^Direct callers on the default branch at 720e62c\./)).toBeInTheDocument();
  });

  it("switches to the graph and back without losing collapsed rows", async () => {
    setup(() => json(MAP));
    fireEvent.click(await screen.findByRole("button", { name: /^rateLimit\(\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));

    expect(screen.getByRole("button", { name: "Graph" })).toHaveAttribute("aria-pressed", "true");
    const graph = screen.getByRole("group", { name: "Blast radius graph" });
    expect(within(graph).getByRole("link", { name: /^publicRouter — Open src\/api\/public\/index\.ts:23/ })).toHaveAttribute(
      "href",
      `https://github.com/acme/api/blob/${SHA}/src/api/public/index.ts#L23`,
    );
    expect(screen.getByText("Cron or job")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByText(/Not everything is drawn/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^rateLimit\(\)/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tree" }));
    expect(symbolRow(/^rateLimit\(\)/)).toHaveAttribute("aria-expanded", "false");
  });

  it("opens a big map in steps and draws one picked symbol in the graph", async () => {
    const downstream = Array.from({ length: 92 }, (_, i) => ({
      symbol: `sym${i}`,
      callers: Array.from({ length: i === 0 ? 20 : 1 }, (_, c) => ({ name: `fn${i}_${c}`, file: `src/f${i}.ts`, line: c + 1 })),
      callers_total: i === 0 ? 25 : 1,
      endpoints_affected: [],
      crons_affected: [],
    }));
    setup(() =>
      json({
        ...MAP,
        changed_symbols: downstream.map((d) => ({ name: d.symbol, file: "src/x.ts", kind: "function" })),
        downstream,
        file_facts: [],
      }),
    );

    await screen.findByRole("button", { name: /^sym0\(\)/ });
    const rows = () => screen.getAllByRole("button", { name: /^sym\d+\(\)/ });
    expect(rows()).toHaveLength(8);
    expect(rows().filter((r) => r.getAttribute("aria-expanded") === "true")).toHaveLength(3);

    // 5 of 20 returned of 25 real callers.
    const callers = () => screen.getAllByRole("link", { name: /src\/f0\.ts/ });
    expect(callers()).toHaveLength(5);
    expect(screen.getByText("Showing the top 5 of 25 callers.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 20 callers" }));
    expect(callers()).toHaveLength(20);
    expect(screen.getByText("Showing the top 20 of 25 callers.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show fewer callers" }));
    expect(callers()).toHaveLength(5);

    const more = screen.getByRole("button", { name: "Show 20 more symbols" });
    fireEvent.click(more);
    expect(rows()).toHaveLength(28);
    for (let i = 0; i < 3; i++) fireEvent.click(more);
    fireEvent.click(screen.getByRole("button", { name: "Show 4 more symbols" }));
    expect(rows()).toHaveLength(92);
    expect(more).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    const graph = screen.getByRole("group", { name: "Blast radius graph" });
    expect(within(graph).getAllByRole("link")).toHaveLength(6 + 1 + 1);
    expect(screen.getByText("Not everything is drawn. The tree shows more.")).toBeInTheDocument();
    const select = screen.getByRole("combobox", { name: /^Symbol/ });
    fireEvent.change(select, { target: { value: "sym0" } });
    expect(within(graph).getAllByRole("link")).toHaveLength(20);
    fireEvent.change(select, { target: { value: "sym5" } });
    expect(within(graph).getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByText(/Not everything is drawn/)).not.toBeInTheDocument();
  });

  it("shows the badge, the reason and the full map together when the index is incomplete", async () => {
    setup(() => json({ ...MAP, degraded: true, reason: "index_partial" }));
    expect(await screen.findByText("Index incomplete")).toBeInTheDocument();
    expect(screen.getByText("Some files were skipped or not linked, so callers may be missing.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rebuild index" })).toBeEnabled();
    expect(screen.getByRole("list", { name: "Blast radius summary" })).toBeInTheDocument();
    expect(symbolRow(/^rateLimit\(\) 2 callers$/)).toBeInTheDocument();
  });

  it("shows plain text instead of links when the indexed commit is unknown", async () => {
    setup(() => json({ ...MAP, indexed_sha: null }));
    expect(await screen.findByText(/lines are not linked/)).toBeInTheDocument();
    expect(screen.getByTitle("src/api/public/index.ts:23")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("says that nothing calls the changed symbols and lists them", async () => {
    setup(() => json({ ...MAP, downstream: [], file_facts: [], totals: { symbols: 4, callers: 0, endpoints: 0, crons: 0 } }));
    expect(await screen.findByText("4 changed symbols, no callers found.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Blast radius summary" })).toHaveTextContent("0 callers");
    const list = screen.getByRole("list", { name: /no callers found/ });
    expect(within(list).getByText("rateLimit()")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Graph" })).not.toBeInTheDocument();
    expect(screen.getByText(/at 720e62c\./)).toBeInTheDocument();
  });

  it("explains a PR without indexed symbols and a PR without files", async () => {
    const empty = { ...MAP, changed_symbols: [], downstream: [], file_facts: [] };
    const zero = { symbols: 0, callers: 0, endpoints: 0, crons: 0 };
    setup(() => json({ ...empty, totals: zero }));
    expect(await screen.findByText(/^No indexed symbols in the changed files/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Blast radius summary" })).toBeInTheDocument();
    expect(screen.getByText(/at 720e62c\./)).toBeInTheDocument();
    cleanup();

    setup(() => json({ ...empty, changed_files: 0, totals: null, indexed_sha: null }));
    expect(await screen.findByText(/^No changed files are stored/)).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByText("No index")).not.toBeInTheDocument();
  });

  it("offers Retry after a failed load; a failed background refetch keeps the map", async () => {
    let ok = false;
    const { qc, fetchMock } = setup(() => (ok ? json(MAP) : json({ error: { message: "boom" } }, 500)));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the blast radius.");
    // Prior PRs do not depend on the map.
    expect(await screen.findByText("No earlier merged PR touched these files.")).toBeInTheDocument();
    ok = true;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /^rateLimit\(\)/ })).toBeInTheDocument();

    ok = false;
    const before = fetchMock.mock.calls.length;
    await act(() => qc.invalidateQueries({ queryKey: blastKeys.all }));
    await waitFor(() => expect(qc.getQueryState(blastKeys.detail("pr1", "head1"))?.status).toBe("error"));
    expect(fetchMock.mock.calls.length).toBe(before + 1);
    expect(symbolRow(/^rateLimit\(\)/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
