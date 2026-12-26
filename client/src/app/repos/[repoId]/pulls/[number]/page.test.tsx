/* PR page: the page address (SPEC-03 D9), what Overview gets from the page, and a
   failed background refresh. The address and `fetch` are fakes; the rest is real. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrBriefState, PrDetail, PrMeta, Repo, ReviewRecord, SmartDiff } from "@devdigest/shared";
import blast from "../../../../../../messages/en/blast.json";
import brief from "../../../../../../messages/en/brief.json";
import common from "../../../../../../messages/en/common.json";
import prReview from "../../../../../../messages/en/prReview.json";
import runs from "../../../../../../messages/en/runs.json";
import shell from "../../../../../../messages/en/shell.json";
import { RepoProvider } from "@/lib/repo-context";
import PRDetailPage from "./page";

const PR_PATH = "/repos/repo1/pulls/7";

/** The page address: `replace` changes it and draws the page again; `push` only records. */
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
    push: vi.fn(),
    query: () => query,
    subscribe: (l: () => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
});
vi.mock("next/navigation", async () => {
  const { useMemo, useSyncExternalStore } = await import("react");
  const router = { replace: nav.replace, push: nav.push, prefetch: vi.fn(), back: vi.fn() };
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
let answers: Record<string, () => Response | Promise<Response>>;
let calls: string[];
let posts: string[];
/** An answer the test gives later. */
function later() {
  let resolve!: (res: Response) => void;
  const promise = new Promise<Response>((res) => (resolve = res));
  return { promise, resolve };
}
let qc: QueryClient;

beforeEach(() => {
  nav.go(PR_PATH);
  nav.replace.mockClear();
  calls = [];
  posts = [];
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
    vi.fn(async (url: string, init?: RequestInit) => {
      const { pathname } = new URL(url);
      calls.push(pathname);
      if (init?.method === "POST") posts.push(pathname);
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

describe("PR page: multi-agent review (SPEC-08 AC-13, AC-17)", () => {
  it("links to the latest run of this PR and opens the page of a new one", async () => {
    answers["/agents"] = () => json([{ id: "a1", name: "Security", enabled: true }]);
    answers["/pulls/pr1/multi-agent-runs/latest"] = () => json({ id: "m1" });
    answers["/pulls/pr1/review"] = () => json({ pr_id: "pr1", runs: [], reviews: [], multi_agent_run_id: "m2" });
    renderPage();
    expect(await screen.findByRole("link", { name: "Latest multi-agent run" })).toHaveAttribute(
      "href",
      "/repos/repo1/multi-agent/m1",
    );
    fireEvent.click(screen.getByRole("button", { name: "Run Review" }));
    fireEvent.click(await screen.findByRole("button", { name: "Run multi-agent review (1)" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/repo1/multi-agent/m2"));
    expect(posts).toEqual(["/pulls/pr1/review"]);
  });
});

describe("PR page: agents that end (SPEC-08 AC-13)", () => {
  it("refreshes the data of the PR when one of two agents ends, whatever tab is open", async () => {
    vi.stubGlobal("EventSource", class {
      addEventListener() {}
      close() {}
    });
    const active = (...ids: string[]) => json(ids.map((run_id) => ({ run_id, agent_id: run_id, agent_name: run_id, ran_at: null })));
    answers["/pulls/pr1/runs/active"] = () => active("r1", "r2");
    renderPage(); // Overview
    await screen.findByText("Description of the author.");
    await waitFor(() => expect(qc.getQueryData(["pr-active-runs", "pr1"])).toHaveLength(2));
    await waitFor(() => expect(qc.isFetching()).toBe(0));

    const derived = ["/pulls/pr1/reviews", "/pulls/pr1/runs", "/pulls/pr1/intent", "/repos/repo1/pulls"];
    qc.setQueryData(["smart-diff", "pr1"], { groups: [] }); // left from an earlier look at Files changed
    calls = [];
    answers["/pulls/pr1/runs/active"] = () => active("r2");
    answers["/pulls/pr1/reviews"] = () => json([review("v1", "comment", "Fast Agent")]);
    const poll = () => act(() => qc.refetchQueries({ queryKey: ["pr-active-runs", "pr1"] }));
    await poll();
    await waitFor(() => expect(calls).toEqual(expect.arrayContaining(derived)));
    expect(qc.getQueryState(["smart-diff", "pr1"])?.isInvalidated).toBe(true);

    // The other one still runs, and the finished one is already there.
    fireEvent.click(tab(/^Agent runs/));
    expect((await screen.findAllByText("Fast Agent"))[0]).toBeInTheDocument();
    expect(screen.getByText("Review in progress…")).toBeInTheDocument();

    await waitFor(() => expect(qc.isFetching()).toBe(0));
    calls = [];
    await poll();
    expect(calls).toEqual(["/pulls/pr1/runs/active"]); // nobody ended: nothing else is read
  });
});

describe("PR page: the stored files follow the stored head (SPEC-03 AC-8, AC-32)", () => {
  const count = (path: string) => calls.filter((c) => c === path).length;
  const detailReads = () => count("/pulls/pr1");
  const regenerate = () =>
    within(screen.getByRole("region", { name: "PR Brief" })).getByRole("button", { name: "Regenerate" });
  /** What the poll of the PR list does when it brings another head. */
  const listHead = (head_sha: string) => {
    answers["/repos/repo1/pulls"] = () => json([{ ...META, head_sha }]);
    return act(() => qc.refetchQueries({ queryKey: ["pulls", "repo1"] }));
  };
  const ready = async () => {
    await waitFor(() => expect(regenerate()).toBeEnabled());
    await waitFor(() => expect(qc.isFetching()).toBe(0));
  };
  /** Gives every request that may still follow the time to start. */
  const quiet = () => act(async () => void (await new Promise((done) => setTimeout(done))));

  it("a new head in the list reads the detail once; Generate is never active before that read ends", async () => {
    renderPage();
    await ready();
    expect(detailReads()).toBe(1); // the live head differs from the stored one: no reason to read twice
    const intentReads = count("/pulls/pr1/intent");

    const read = later();
    const activeAtStart: boolean[] = [];
    answers["/pulls/pr1"] = () => {
      activeAtStart.push(!regenerate().hasAttribute("disabled"));
      return read.promise;
    };
    await listHead("stored2");
    await waitFor(() => expect(detailReads()).toBe(2));
    expect(activeAtStart).toEqual([false]);
    expect(regenerate()).toBeDisabled();
    expect(regenerate()).toHaveAccessibleDescription(/changed files/);

    // GitHub is ahead of the list again: that must not start a loop.
    read.resolve(json({ ...DETAIL, head_sha: "live1000" }));
    await ready();
    await listHead("stored2");
    await quiet();
    expect(detailReads()).toBe(2);
    expect(count("/pulls/pr1/intent")).toBe(intentReads);
    expect(posts).toEqual([]);
  });

  it("a failed read is not repeated for the same head, and Generate is active again", async () => {
    renderPage();
    await ready();
    answers["/pulls/pr1"] = () => json({ error: { code: "internal", message: "boom" } }, 500);
    await listHead("stored2");
    await waitFor(() => expect(detailReads()).toBe(2));
    await ready();
    await listHead("stored2");
    await quiet();
    expect(detailReads()).toBe(2);
    await listHead("stored3");
    await waitFor(() => expect(detailReads()).toBe(3));
  });

  it("a head that changes during a read is read after it, and Generate waits for both", async () => {
    qc.setQueryData(["pull", "pr1"], DETAIL, { updatedAt: Date.now() - 60_000 }); // old: read again on opening
    const first = later();
    const second = later();
    answers["/pulls/pr1"] = () => (detailReads() === 1 ? first.promise : second.promise);
    renderPage();
    const region = await screen.findByRole("region", { name: "PR Brief" });
    await within(region).findByRole("button", { name: "Regenerate" });
    expect(regenerate()).toBeDisabled();
    expect(await within(region).findByText(/changed files/)).toBeInTheDocument();
    const briefReads = count("/pulls/pr1/brief");
    await listHead("stored2");
    await waitFor(() => expect(count("/pulls/pr1/brief")).toBeGreaterThan(briefReads)); // the page has the new head
    await quiet();
    expect(detailReads()).toBe(1); // one after the other: both write the stored files
    first.resolve(json(DETAIL));
    await waitFor(() => expect(detailReads()).toBe(2));
    expect(regenerate()).toBeDisabled();
    second.resolve(json(DETAIL));
    await ready();
    expect(detailReads()).toBe(2);
  });

  it("a cached detail is read on opening only when its head is not the one of the list", async () => {
    qc.setQueryData(["pull", "pr1"], { ...DETAIL, head_sha: META.head_sha });
    renderPage();
    await ready();
    expect(detailReads()).toBe(0);
    cleanup();

    qc.clear();
    qc.setQueryData(["pull", "pr1"], { ...DETAIL, head_sha: "older" });
    renderPage();
    await waitFor(() => expect(detailReads()).toBe(1));
    await ready();
    expect(detailReads()).toBe(1);
  });

  it("a read left from the last visit does not count for a head that was stored since", async () => {
    const old = later();
    answers["/pulls/pr1"] = () => old.promise;
    const view = renderPage();
    await waitFor(() => expect(detailReads()).toBe(1));
    view.unmount();
    qc.setQueryData(["pulls", "repo1"], [{ ...META, head_sha: "stored2" }]);
    answers["/repos/repo1/pulls"] = () => json([{ ...META, head_sha: "stored2" }]);
    answers["/pulls/pr1"] = () => json({ ...DETAIL, head_sha: "stored2" });
    renderPage();
    await quiet();
    expect(detailReads()).toBe(1);
    await act(async () => old.resolve(json({ ...DETAIL, head_sha: "stored1" })));
    await waitFor(() => expect(detailReads()).toBe(2));
    await ready();
    expect(detailReads()).toBe(2);
  });

  const groups = (...paths: string[]): SmartDiff => ({
    groups: [{ role: "core", files: paths.map((path) => ({ path, additions: 1, deletions: 0, finding_lines: [] })) }],
    split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
  });
  const NEW_FILE = { path: "src/new.ts", additions: 1, deletions: 0, patch: "@@ -0,0 +1,1 @@\n+brand-new;" };

  it("Files changed: the groups follow the files that a new head brought, without a second jump", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    answers["/pulls/pr1/smart-diff"] = () => json(groups("src/a.ts"));
    nav.go(`${PR_PATH}?tab=diff&file=src%2Fa.ts&line=2`);
    renderPage();
    expect(await screen.findByText("added-line;")).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));

    answers["/pulls/pr1"] = () => json({ ...DETAIL, files: [...DETAIL.files, NEW_FILE] });
    answers["/pulls/pr1/smart-diff"] = () => json(groups("src/a.ts", "src/new.ts"));
    await listHead("stored2");
    expect(await screen.findByText("brand-new;")).toBeInTheDocument();
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["still on their way", false],
    ["already shown", true],
  ])("Files changed: a target that only the new files have gets no wrong message first; old groups %s", async (_, shown) => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    qc.setQueryData(["pull", "pr1"], { ...DETAIL, head_sha: "older" });
    const smart = later();
    // The first answer was made from the old files and is still on its way.
    answers["/pulls/pr1/smart-diff"] = () =>
      count("/pulls/pr1/smart-diff") === 1 ? smart.promise : json(groups("src/a.ts", "src/new.ts"));
    const read = later();
    answers["/pulls/pr1"] = () => read.promise;
    nav.go(`${PR_PATH}?tab=diff&file=src%2Fnew.ts&line=1`);
    renderPage();
    await waitFor(() => expect(detailReads()).toBe(1));
    if (shown) {
      await act(async () => smart.resolve(json(groups("src/a.ts"))));
      expect(await screen.findByText("added-line;")).toBeInTheDocument();
    }
    let wrong = false;
    const seen = new MutationObserver(() => {
      wrong ||= document.body.textContent!.includes("not in this");
    });
    seen.observe(document.body, { childList: true, subtree: true });
    read.resolve(json({ ...DETAIL, files: [...DETAIL.files, NEW_FILE] }));
    await quiet();
    await act(async () => smart.resolve(json(groups("src/a.ts"))));
    expect(await screen.findByText("brand-new;")).toBeInTheDocument();
    await waitFor(() => expect(scroll).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    seen.disconnect();
    expect(wrong).toBe(false);
    expect(scroll).toHaveBeenCalledTimes(1);
  });
});
