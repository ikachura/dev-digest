/* PR page: the page address (SPEC-03 D9), what Overview gets from the page, and a
   failed background refresh. The address and `fetch` are fakes; the rest is real. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefState, PrDetail, PrMeta, Repo, ReviewRecord } from "@devdigest/shared";
import blast from "../../../../../../messages/en/blast.json";
import brief from "../../../../../../messages/en/brief.json";
import common from "../../../../../../messages/en/common.json";
import prReview from "../../../../../../messages/en/prReview.json";
import runs from "../../../../../../messages/en/runs.json";
import shell from "../../../../../../messages/en/shell.json";
import { RepoProvider } from "@/lib/repo-context";
import PRDetailPage from "./page";

const PR_PATH = "/repos/repo1/pulls/7";

/** The page address: `replace` and `push` change it and draw the page again. */
const nav = vi.hoisted(() => {
  let query = "";
  const listeners = new Set<() => void>();
  const go = (href: string) => {
    query = href.split("?")[1] ?? "";
    listeners.forEach((l) => l());
  };
  return {
    go,
    replace: vi.fn(go),
    query: () => query,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const router = { replace: nav.replace, push: vi.fn(), prefetch: vi.fn(), back: vi.fn() };
  return {
    useParams: () => ({ repoId: "repo1", number: "7" }),
    usePathname: () => "/repos/repo1/pulls/7",
    useRouter: () => router,
    useSearchParams: () => {
      const query = useSyncExternalStore(nav.subscribe, nav.query);
      return useMemo(() => new URLSearchParams(query), [query]);
    },
  };
});

const META: PrMeta = {
  id: "pr1",
  number: 7,
  title: "Add a rate limit",
  author: "dana",
  branch: "limit",
  base: "main",
  head_sha: "stored1",
  additions: 1,
  deletions: 0,
  files_count: 1,
  status: "open",
};
const DETAIL: PrDetail = {
  ...META,
  head_sha: "live999", // GET /pulls/:id answers with the head on GitHub
  body: "Description of the author.",
  files: [{ path: "src/a.ts", additions: 1, deletions: 0, patch: "@@ -1,1 +1,2 @@\n a;\n+added-line;" }],
  commits: [],
};
const REPO = { id: "repo1", full_name: "acme/api", clone_path: null } as unknown as Repo;
const STATE: PrBriefState = {
  brief: {
    commit: "stored1",
    indexed_sha: null,
    summary: "Adds a rate limit to stop abuse.",
    risks: [],
    review_focus: [{ file: "src/a.ts", line: 2, reason: "Start here.", source: "pr" }],
    left_out: { risks: false, review_focus: false },
    missing: [],
  },
  outdated: false,
  failure: null,
};
const review = (id: string, verdict: ReviewRecord["verdict"], agent: string): ReviewRecord => ({
  id,
  pr_id: "pr1",
  agent_id: id,
  run_id: null,
  agent_name: agent,
  kind: "review",
  verdict,
  summary: null,
  score: 50,
  model: null,
  created_at: "2026-12-25T00:00:00Z",
  findings: [],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let answers: Record<string, () => Response>;
let calls: string[];
let qc: QueryClient;

beforeEach(() => {
  nav.go(PR_PATH);
  nav.replace.mockClear();
  calls = [];
  answers = {
    "/repos": () => json([REPO]),
    "/repos/repo1/pulls": () => json([META]),
    "/pulls/pr1": () => json(DETAIL),
    "/pulls/pr1/reviews": () => json([]),
    "/pulls/pr1/brief": () => json(STATE),
    "/pulls/pr1/comments": () => json([]),
  };
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      return answers[pathname]?.() ?? json({ error: { code: "not_found", message: "not in this test" } }, 404);
    }),
  );
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () =>
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast, brief, common, prReview, runs, shell }}>
        <RepoProvider>
          <PRDetailPage />
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
const tab = (name: RegExp) => screen.getByRole("button", { name });

describe("PR page", () => {
  it("SPEC-03 D9: switching tabs drops the target from the address; a click on the open tab does nothing", async () => {
    nav.go(`${PR_PATH}?tab=diff&file=src%2Fa.ts&line=2&trace=run1`);
    renderPage();
    expect(await screen.findByText("added-line;")).toBeInTheDocument();

    fireEvent.click(tab(/^Files changed/));
    expect(nav.replace).not.toHaveBeenCalled();
    expect(nav.query()).toContain("file=src%2Fa.ts&line=2");

    fireEvent.click(tab(/^Overview/));
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenLastCalledWith(`${PR_PATH}?tab=overview&trace=run1`);
    expect(await screen.findByText("Description of the author.")).toBeInTheDocument();

    fireEvent.click(tab(/^Files changed/));
    expect(nav.replace).toHaveBeenLastCalledWith(`${PR_PATH}?tab=diff&trace=run1`);
  });

  it("stays on screen when a background refresh of the PR fails, and shows the error only for a failed first load", async () => {
    renderPage();
    expect(await screen.findByText("Description of the author.")).toBeInTheDocument();
    answers["/pulls/pr1"] = () => json({ error: { code: "internal", message: "boom" } }, 500);
    await act(() => qc.refetchQueries({ queryKey: ["pull", "pr1"], exact: true }));
    await waitFor(() => expect(qc.getQueryState(["pull", "pr1"])?.status).toBe("error"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Add a rate limit");
    expect(screen.getByText("Description of the author.")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load this pull request")).not.toBeInTheDocument();

    cleanup();
    qc.clear();
    renderPage();
    expect(await screen.findByText("Couldn't load this pull request")).toBeInTheDocument();
  });

  it("SPEC-03 AC-4, AC-22, AC-27: Overview gets the newest review, the PR address and the head of the PR list", async () => {
    answers["/pulls/pr1/reviews"] = () =>
      json([review("r2", "comment", "Newest Agent"), review("r1", "approve", "Older Agent")]);
    renderPage();
    const block = within(await screen.findByRole("region", { name: "PR Brief" }));
    expect(await block.findByText("Newest Agent")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "src/a.ts:2" })).toHaveAttribute(
      "href",
      `${PR_PATH}?tab=diff&file=src%2Fa.ts&line=2`,
    );

    const briefReads = () => calls.filter((path) => path === "/pulls/pr1/brief").length;
    expect(briefReads()).toBe(1);
    answers["/pulls/pr1/brief"] = () => json({ ...STATE, outdated: true });
    answers["/repos/repo1/pulls"] = () => json([{ ...META, head_sha: "stored2" }]);
    await act(() => qc.refetchQueries({ queryKey: ["pulls", "repo1"] }));
    expect(await block.findByText(/Out of date/)).toBeInTheDocument();
    expect(briefReads()).toBe(2);
  });
});
