/* OverviewTab with the PR Brief (SPEC-03): states of the brief block, risks and
   review focus, and how they work with the Intent card. Real QueryClient and
   hooks; only `fetch` is mocked. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import type {
  BriefMissing,
  FindingRecord,
  PrBrief,
  PrBriefState,
  PrIntentResponse,
  ReviewRecord,
} from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { OverviewTab } from "./OverviewTab";

const PR_PATH = "/repos/repo1/pulls/7";
const INTENT_RISK = "Risk of the intent card";

const BRIEF: PrBrief = {
  commit: "aaaaaaa1111",
  indexed_sha: "bbbbbbb2222",
  summary: "Adds a rate limit to stop abuse.",
  risks: [
    {
      kind: "security",
      title: "Limiter can be bypassed",
      explanation: "The key comes from a header.",
      severity: "high",
      file_refs: ["src/limit.ts", "src/app/[id]/page one.ts"],
    },
    { kind: "data", title: "Counter is lost", explanation: "It lives in memory.", severity: "low", file_refs: ["src/store.ts"] },
  ],
  review_focus: [
    { file: "src/limit.ts", line: 12, reason: "Reads the header.", source: "pr" },
    { file: "src/server.ts", line: 88, reason: "Calls the limiter.", source: "map" },
  ],
  left_out: { risks: false, review_focus: false },
  missing: [],
};
const saved = (patch: Partial<PrBrief> = {}, state: Partial<PrBriefState> = {}): PrBriefState => ({
  brief: { ...BRIEF, ...patch },
  outdated: false,
  failure: null,
  ...state,
});
const NONE: PrBriefState = { brief: null, outdated: false, failure: null };

const INTENT: PrIntentResponse = {
  intent: {
    pr_id: "pr1",
    intent: "Limit the public API.",
    in_scope: [],
    out_of_scope: [],
    risk_areas: [{ label: INTENT_RISK, kind: "auth" }],
  },
  state: "fresh",
  error: null,
};

const finding = (id: string, dismissed = false): FindingRecord => ({
  id,
  severity: "WARNING",
  category: "bug",
  title: id,
  file: "src/limit.ts",
  start_line: 1,
  end_line: 1,
  rationale: "why",
  suggestion: null,
  confidence: 0.9,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: dismissed ? "2026-12-25T00:00:00Z" : null,
});
const REVIEW: ReviewRecord = {
  id: "r1",
  pr_id: "pr1",
  agent_id: "a1",
  run_id: "run1",
  agent_name: "Security Reviewer",
  kind: "review",
  verdict: "request_changes",
  summary: "Text of the reviewer.",
  score: 61,
  model: null,
  created_at: "2026-12-25T00:00:00Z",
  findings: [finding("f1"), finding("f2", true)],
};

type Answer = Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failed = (status: number) => json({ error: { code: "x", message: "raw server text" } }, status);
/** An answer the test gives later. */
function later() {
  let resolve!: (res: Response) => void;
  const promise = new Promise<Response>((res) => (resolve = res));
  return { promise, resolve };
}

let api: { read: () => Answer; generate: () => Answer; intent: () => Answer; regenerateIntent: () => Answer };
let calls: string[];
let qc: QueryClient;

beforeEach(() => {
  calls = [];
  api = {
    read: () => json(saved()),
    generate: () => json(saved()),
    intent: () => json(INTENT),
    regenerateIntent: () => json(INTENT),
  };
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const path = new URL(url).pathname;
      calls.push(`${method} ${path}`);
      if (path === "/pulls/pr1/brief") return method === "POST" ? api.generate() : api.read();
      if (path === "/pulls/pr1/intent") return api.intent();
      if (path === "/pulls/pr1/intent/regenerate") return api.regenerateIntent();
      return failed(404); // the blast card is not the subject here
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

type Props = Partial<React.ComponentProps<typeof OverviewTab>>;
const ui = (props: Props = {}, messages: AbstractIntlMessages = { blast, brief, prReview }) => (
  <QueryClientProvider client={qc}>
    <NextIntlClientProvider locale="en" messages={messages}>
      <OverviewTab
        prId="pr1"
        prPath={PR_PATH}
        prBody="Description of the author."
        storedHeadSha="aaaaaaa1111"
        latestReview={null}
        repoId="repo1"
        repoFullName="acme/api"
        headSha="aaaaaaa1111"
        filesReady
        hasClone
        {...props}
      />
    </NextIntlClientProvider>
  </QueryClientProvider>
);
const open = (props?: Props) => render(ui(props));

const block = () => within(screen.getByRole("region", { name: "PR Brief" }));
const intentCard = () => within(screen.getByRole("region", { name: "Intent" }));
const button = (name: string) => block().getByRole("button", { name });
const reads = () => calls.filter((c) => c === "GET /pulls/pr1/brief").length;
const generations = () => calls.filter((c) => c === "POST /pulls/pr1/brief").length;
/** Waits until the button can be pressed, then presses it. */
async function press(name: string) {
  await waitFor(() => expect(button(name)).toBeEnabled());
  fireEvent.click(button(name));
}
const isBefore = (a: Element, b: Element) =>
  Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("OverviewTab: what is shown", () => {
  it("AC-1, AC-3, AC-6: without a brief the block offers Generate, the intent keeps its risks, nothing is generated", async () => {
    api.read = () => json(NONE);
    open();
    await waitFor(() => expect(button("Generate brief")).toBeEnabled());
    expect(intentCard().getByText(INTENT_RISK)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /Review focus/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: "Risk areas" })).toHaveLength(1); // the intent's own
    expect(isBefore(button("Generate brief"), screen.getByRole("region", { name: "Intent" }))).toBe(true);
    expect(calls.filter((c) => c.startsWith("POST"))).toEqual([]);
  });

  it("AC-2, AC-3: with a brief the parts stand in the order of the spec, risks in the column of the intent", async () => {
    open();
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(await screen.findByText("Limit the public API.")).toBeInTheDocument();
    const intent = screen.getByRole("region", { name: "Intent" });
    const risks = screen.getByRole("region", { name: "Risk areas" });
    const parts = [
      screen.getByRole("region", { name: "PR Brief" }),
      intent,
      risks,
      screen.getByRole("region", { name: "Blast radius" }),
      screen.getByRole("region", { name: /Review focus/ }),
      screen.getByText("Description of the author."),
    ];
    for (let i = 1; i < parts.length; i++) expect(isBefore(parts[i - 1]!, parts[i]!)).toBe(true);
    expect(risks.parentElement).toBe(intent.parentElement);
    expect(button("Regenerate")).toBeInTheDocument();
    expect(intentCard().queryByText(INTENT_RISK)).not.toBeInTheDocument();
  });

  it("AC-3, AC-20: empty lists stay visible with their reason, and still replace the risks of the intent", async () => {
    api.read = () => json(saved({ risks: [], review_focus: [] }));
    open();
    expect(await screen.findByText("The model named no risks.")).toBeInTheDocument();
    expect(screen.getByText("The model named no places to read first.")).toBeInTheDocument();
    expect(await screen.findByText("Limit the public API.")).toBeInTheDocument();
    expect(screen.queryByText(INTENT_RISK)).not.toBeInTheDocument();

    api.read = () =>
      json(saved({ risks: [], review_focus: [], left_out: { risks: true, review_focus: true } }));
    await act(() => qc.refetchQueries({ queryKey: ["pull-brief"] }));
    expect(await screen.findByText(/risks were left out because their files could not be confirmed/)).toBeInTheDocument();
    expect(screen.getByText(/places were left out because their files or lines could not be confirmed/)).toBeInTheDocument();
  });

  it("AC-4: the banner shows the newest review as in Agent runs, with the summary of the brief once", async () => {
    const view = open({ latestReview: REVIEW });
    expect(await block().findByText("Request changes")).toBeInTheDocument();
    expect(block().getByText("2 findings")).toBeInTheDocument(); // the dismissed one counts too
    expect(block().getByText("61")).toBeInTheDocument();
    expect(block().getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getAllByText(BRIEF.summary)).toHaveLength(1);
    expect(screen.queryByText("Text of the reviewer.")).not.toBeInTheDocument();

    const readsBefore = reads();
    view.rerender(ui({ latestReview: { ...REVIEW, id: "r2", verdict: "approve", score: 90, findings: [] } }));
    expect(block().getByText("Approve")).toBeInTheDocument();
    expect(block().getByText("0 findings")).toBeInTheDocument();
    expect(block().getByText(BRIEF.summary)).toBeInTheDocument();

    for (const latestReview of [{ ...REVIEW, verdict: null }, null]) {
      view.rerender(ui({ latestReview }));
      expect(block().queryByText(/findings/)).not.toBeInTheDocument();
      expect(screen.getAllByText(BRIEF.summary)).toHaveLength(1);
    }
    expect(reads()).toBe(readsBefore);
  });

  it("AC-5: placeholder, then a load error with Retry only; a failed background read keeps the brief", async () => {
    const first = later();
    api.read = () => first.promise;
    open();
    expect(block().getByText("Loading the brief…")).toBeInTheDocument();
    expect(block().queryByRole("button")).not.toBeInTheDocument();
    expect(await screen.findByText("Limit the public API.")).toBeInTheDocument();
    expect(screen.queryByText(INTENT_RISK)).not.toBeInTheDocument(); // D8: unknown yet

    first.resolve(failed(500));
    expect(await block().findByText("Couldn't load the brief.")).toBeInTheDocument();
    expect(block().getAllByRole("button").map((b) => b.textContent)).toEqual(["Retry"]);
    expect(screen.getByText(INTENT_RISK)).toBeInTheDocument();

    api.read = () => json(saved());
    fireEvent.click(button("Retry"));
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(generations()).toBe(0);

    api.read = () => failed(500);
    await act(() => qc.refetchQueries({ queryKey: ["pull-brief"] }));
    await waitFor(() => expect(qc.getQueryState(["pull-brief", "pr1"])?.status).toBe("error"));
    expect(screen.getByText(BRIEF.summary)).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the brief.")).not.toBeInTheDocument();
  });
});

describe("OverviewTab: generation", () => {
  it("AC-7: the first generation shows a skeleton, survives leaving the tab and ends with the brief", async () => {
    api.read = () => json(NONE);
    const answer = later();
    api.generate = () => answer.promise;
    const view = open();
    await press("Generate brief");
    fireEvent.click(button("Generate brief")); // a double click
    expect(await block().findByText("Generating the brief…")).toBeInTheDocument();
    expect(button("Generate brief")).toBeDisabled();

    view.unmount();
    open();
    expect(await block().findByText("Generating the brief…")).toBeInTheDocument();
    expect(button("Generate brief")).toBeDisabled();

    api.read = () => json(saved());
    answer.resolve(json(saved()));
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    await waitFor(() => expect(button("Regenerate")).toBeEnabled());
    expect(generations()).toBe(1);
  });

  it("AC-7: a regeneration keeps the saved brief with a note; a result that comes while the tab is closed is shown", async () => {
    const answer = later();
    api.generate = () => answer.promise;
    const view = open();
    await press("Regenerate");
    expect(await block().findByText(/Making a new brief/)).toBeInTheDocument();
    expect(button("Regenerate")).toBeDisabled();
    expect(screen.getByText(BRIEF.summary)).toBeInTheDocument();

    view.unmount();
    const next = saved({ summary: "A newer summary." });
    api.read = () => json(next);
    await act(async () => answer.resolve(json(next)));
    open();
    expect(await screen.findByText("A newer summary.")).toBeInTheDocument();
    expect(block().queryByText(/Making a new brief/)).not.toBeInTheDocument();
  });

  it("AC-8: Generate waits for the first load of the intent and is active again after a failed one", async () => {
    api.read = () => json(NONE);
    const intent = later();
    api.intent = () => intent.promise;
    open();
    const generate = await block().findByRole("button", { name: "Generate brief" });
    expect(generate).toBeDisabled();
    expect(generate).toHaveAccessibleDescription(/Waiting for the intent/);
    intent.resolve(failed(500));
    await waitFor(() => expect(button("Generate brief")).toBeEnabled());
    expect(block().queryByText(/Waiting for the intent/)).not.toBeInTheDocument();
  });

  it("AC-8: Regenerate and Retry wait while the intent is re-read or regenerated", async () => {
    api.generate = () => json(saved({}, { failure: "model_failed" }));
    open();
    await press("Regenerate");
    await waitFor(() => expect(button("Retry")).toBeEnabled());

    const waiting = async () => {
      expect(await block().findByText(/Waiting for the intent/)).toBeInTheDocument();
      for (const name of ["Regenerate", "Retry"]) {
        expect(button(name)).toBeDisabled();
        expect(button(name)).toHaveAccessibleDescription(/Waiting for the intent/);
      }
    };
    const reread = later();
    api.intent = () => reread.promise;
    act(() => void qc.invalidateQueries({ queryKey: ["pull-intent", "pr1"] }));
    await waiting();
    reread.resolve(json(INTENT));
    await waitFor(() => expect(button("Retry")).toBeEnabled());

    const regenerated = later();
    api.regenerateIntent = () => regenerated.promise;
    fireEvent.click(intentCard().getByRole("button", { name: "Regenerate" }));
    await waiting();
    regenerated.resolve(json(INTENT));
    await waitFor(() => expect(button("Regenerate")).toBeEnabled());
    expect(button("Retry")).toBeEnabled();
  });

  it("AC-8: every Generate button waits for the changed files too, and the text names what is missing", async () => {
    api.read = () => json(NONE);
    api.generate = () => json({ ...NONE, failure: "model_failed" });
    const view = open();
    await press("Generate brief");
    await waitFor(() => expect(button("Retry")).toBeEnabled());

    const expectWaiting = (names: string[], text: string) => {
      for (const name of names) {
        expect(button(name)).toBeDisabled();
        expect(button(name)).toHaveAccessibleDescription(text);
      }
    };
    view.rerender(ui({ filesReady: false }));
    expectWaiting(["Generate brief", "Retry"], "Waiting for the changed files: the brief is made from them.");

    const intent = later();
    api.intent = () => intent.promise;
    act(() => void qc.invalidateQueries({ queryKey: ["pull-intent", "pr1"] }));
    expect(await block().findByText(/intent and the changed files/)).toBeInTheDocument();
    expectWaiting(["Generate brief", "Retry"], "Waiting for the intent and the changed files: the brief is made from them.");

    view.rerender(ui());
    expectWaiting(["Generate brief", "Retry"], "Waiting for the intent: the brief is made from it.");
    intent.resolve(json(INTENT));
    await waitFor(() => expect(button("Generate brief")).toBeEnabled());
    expect(block().queryByText(/Waiting for/)).not.toBeInTheDocument();

    api.read = () => json(saved());
    await act(() => qc.refetchQueries({ queryKey: ["pull-brief"] }));
    view.rerender(ui({ filesReady: false }));
    expectWaiting(["Regenerate", "Retry"], "Waiting for the changed files: the brief is made from them.");
    expect(generations()).toBe(1);
  });

  it.each([
    ["no_files", /no changed files are stored/],
    ["no_api_key", /No API key is set/],
    ["model_timeout", /did not answer in time/],
    ["model_failed", /call to the model failed/],
    ["invalid_answer", /answer could not be used/],
    ["save_failed", /could not be saved/],
    ["internal", /unexpected error/],
  ] as const)("AC-15, AC-28: %s gives its reason and Retry, and the saved brief stays", async (failure, text) => {
    api.generate = () => json(saved({}, { failure }));
    open();
    await press("Regenerate");
    const alert = await block().findByRole("alert");
    expect(alert).toHaveTextContent(text);
    expect(screen.getByText(BRIEF.summary)).toBeInTheDocument();
    const keys = within(alert).queryByRole("link", { name: "Add an API key" });
    if (failure === "no_api_key") expect(keys).toHaveAttribute("href", "/settings/api-keys");
    else expect(keys).not.toBeInTheDocument();

    api.generate = () => json(saved({ summary: "Second try." }));
    api.read = () => json(saved({ summary: "Second try." }));
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Second try.")).toBeInTheDocument();
    expect(block().queryByRole("alert")).not.toBeInTheDocument();
    expect(generations()).toBe(2);
  });

  it("AC-28: too many requests, a lost connection and a server error show our reason and read the brief again", async () => {
    api.read = () => json(NONE);
    open();
    const cases: [() => Answer, RegExp][] = [
      [() => failed(429), /Too many requests/],
      [() => Promise.reject(new TypeError("offline")), /connection to the DevDigest API was lost/],
      [() => failed(500), /server could not handle/],
    ];
    for (const [answer, text] of cases) {
      api.generate = answer;
      const before = reads();
      await press("Generate brief");
      expect(await block().findByText(text)).toBeInTheDocument();
      expect(button("Retry")).toBeInTheDocument();
      expect(screen.queryByText(/raw server text|offline/)).not.toBeInTheDocument();
      await waitFor(() => expect(reads()).toBeGreaterThan(before));
    }
  });

  it("D1: the reason is still there after ten minutes on another tab, and the next generation clears it", async () => {
    api.generate = () => json(saved({}, { failure: "model_timeout" }));
    const view = open();
    await press("Regenerate");
    expect(await block().findByText(/did not answer in time/)).toBeInTheDocument();

    vi.useFakeTimers();
    view.unmount();
    vi.advanceTimersByTime(10 * 60_000);
    vi.useRealTimers();
    open();
    expect(await block().findByText(/did not answer in time/)).toBeInTheDocument();

    const answer = later();
    api.generate = () => answer.promise;
    await press("Retry");
    await waitFor(() => expect(block().queryByText(/did not answer in time/)).not.toBeInTheDocument());
  });
});

describe("OverviewTab: freshness and missing data", () => {
  it("AC-27: an out-of-date brief is marked and otherwise the same; a new stored head reads it again", async () => {
    const view = open();
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(block().queryByText(/Out of date/)).not.toBeInTheDocument();
    await waitFor(() => expect(qc.isFetching()).toBe(0));
    const before = reads();

    // The read that runs when the head changes is dropped: its answer may be older.
    const old = later();
    api.read = () => old.promise;
    act(() => void qc.invalidateQueries({ queryKey: ["pull-brief"] }));
    await waitFor(() => expect(reads()).toBe(before + 1));
    api.read = () => json(saved({}, { outdated: true }));
    view.rerender(ui({ storedHeadSha: "ccccccc3333" }));
    expect(await block().findByText(/Out of date/)).toHaveTextContent("aaaaaaa");
    await act(async () => old.resolve(json(saved())));
    expect(block().getByText(/Out of date/)).toBeInTheDocument();
    expect(screen.getByText(BRIEF.summary)).toBeInTheDocument();
    expect(screen.getByText("Limiter can be bypassed")).toBeInTheDocument();
    expect(reads()).toBe(before + 2);
    expect(generations()).toBe(0);
  });

  it("AC-27: a new stored head also replaces a first read that is still running", async () => {
    api.read = () => later().promise; // never answers
    const view = open();
    await waitFor(() => expect(reads()).toBe(1));
    api.read = () => json(saved({}, { outdated: true }));
    view.rerender(ui({ storedHeadSha: "ccccccc3333" }));
    expect(await block().findByText(/Out of date/)).toBeInTheDocument();
  });

  it("AC-27: a generation that answers `up to date` after a newer commit was read ends as out of date", async () => {
    const answer = later();
    api.generate = () => answer.promise;
    open();
    await press("Regenerate");
    api.read = () => json(saved({ summary: "New text." }, { outdated: true }));
    await act(() => qc.refetchQueries({ queryKey: ["pull-brief"] }));
    expect(await block().findByText(/Out of date/)).toBeInTheDocument();
    answer.resolve(json(saved({ summary: "New text." })));
    await waitFor(() => expect(button("Regenerate")).toBeEnabled());
    expect(await block().findByText(/Out of date/)).toBeInTheDocument();
  });

  it("AC-14: every case has its own text; equal reasons share a row with their paths and numbers", async () => {
    const parts = ["files", "callers", "description", "issues", "documents"] as const;
    const docReasons = ["not_found", "empty", "too_large", "unreadable", "no_clone", "over_limit"] as const;
    const missing: BriefMissing[] = [
      { kind: "no_intent" },
      { kind: "old_intent" },
      ...(["flag_off", "index_failed", "index_partial", "repo_too_large", "no_data"] as const).map(
        (reason) => ({ kind: "no_index", reason }) as const,
      ),
      { kind: "partial_index" },
      { kind: "issue", ref: "#11", reason: "not_found" },
      { kind: "issue", ref: "acme/lib#12", reason: "not_found" },
      { kind: "issue", ref: "#13", reason: "no_token" },
      { kind: "issue", ref: "#14", reason: "failed" },
      ...docReasons.map((reason) => ({ kind: "document", path: `docs/${reason}.md`, reason }) as const),
      { kind: "files", stored: 100, total: 130 },
      ...parts.flatMap((part) => [
        { kind: "cut", part, refs: part === "documents" ? ["docs/cut.md"] : [] } as const,
        { kind: "left_out", part, refs: part === "documents" ? ["docs/a.md", "docs/b.md"] : [] } as const,
      ]),
    ];
    const onError = vi.spyOn(console, "error");
    api.read = () => json(saved({ missing }));
    open();
    const list = await block().findByRole("list", { name: "Made without" });
    const rows = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toHaveLength(missing.length - 1); // two issues with one reason
    expect(new Set(rows).size).toBe(rows.length);
    expect(rows.filter((r) => r?.includes("missing."))).toEqual([]); // no untranslated keys
    expect(rows).toContainEqual(expect.stringMatching(/not found.*: #11, acme\/lib#12$/));
    expect(rows).toContainEqual(expect.stringMatching(/100 of 130 changed files/));
    expect(rows).toContainEqual(expect.stringMatching(/documents were left out.*: docs\/a\.md, docs\/b\.md$/));
    for (const reason of docReasons) expect(rows).toContainEqual(expect.stringContaining(`docs/${reason}.md`));
    expect(onError.mock.calls.filter(([e]) => String(e).includes("MISSING"))).toEqual([]);
    onError.mockRestore();
  });

  it("AC-14: nothing missing, no list", async () => {
    open();
    expect(await screen.findByText(BRIEF.summary)).toBeInTheDocument();
    expect(screen.queryByText("Made without")).not.toBeInTheDocument();
  });
});

describe("OverviewTab: risks and review focus", () => {
  it("AC-16, AC-21, AC-23: a risk starts collapsed, says severity and kind in words and links its files without a line", async () => {
    open();
    const risks = within(await screen.findByRole("region", { name: "Risk areas" }));
    const toggle = risks.getByRole("button", { name: /Limiter can be bypassed/ });
    expect(toggle).toHaveAccessibleName(/High severity/);
    expect(toggle).toHaveAccessibleName(/Security/);
    expect(risks.getByRole("button", { name: /Counter is lost/ })).toHaveAccessibleName(/Low severity.*Data/);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(risks.queryByText("The key comes from a header.")).not.toBeInTheDocument();

    // A native button: Enter and Space reach it as a click.
    toggle.focus();
    expect(toggle).toHaveFocus();
    expect(toggle.tagName).toBe("BUTTON");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(risks.getByText("The key comes from a header.")).toBeInTheDocument();
    expect(risks.queryByText("It lives in memory.")).not.toBeInTheDocument();

    expect(risks.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["src/limit.ts", `${PR_PATH}?tab=diff&file=src%2Flimit.ts`],
      ["src/app/[id]/page one.ts", `${PR_PATH}?tab=diff&file=src%2Fapp%2F%5Bid%5D%2Fpage+one.ts`],
      ["src/store.ts", `${PR_PATH}?tab=diff&file=src%2Fstore.ts`],
    ]);
  });

  it("AC-17, AC-23: focus rows show file:line and reason; a map file says `default branch` and links without a line", async () => {
    open();
    const focus = within(await screen.findByRole("region", { name: /Review focus/ }));
    expect(focus.getByText("2")).toBeInTheDocument();
    const [first, second] = focus.getAllByRole("listitem");
    expect(within(first!).getByRole("link", { name: "src/limit.ts:12" })).toHaveAttribute(
      "href",
      `${PR_PATH}?tab=diff&file=src%2Flimit.ts&line=12`,
    );
    expect(first).toHaveTextContent("Reads the header.");
    expect(first).not.toHaveTextContent("default branch");
    expect(within(second!).getByRole("link", { name: "src/server.ts:88" })).toHaveAttribute(
      "href",
      `${PR_PATH}?tab=diff&file=src%2Fserver.ts`,
    );
    expect(within(second!).getByText("default branch at bbbbbbb")).toBeInTheDocument();
    expect(second).toHaveTextContent("Calls the limiter.");

    api.read = () => json(saved({ indexed_sha: null }));
    await act(() => qc.refetchQueries({ queryKey: ["pull-brief"] }));
    expect(await focus.findByText("default branch")).toBeInTheDocument();
  });

  it("untrusted text of the model stays text: no image, no link of its own", async () => {
    const evil = '<img src="http://x/a.png"> [a](http://x) https://x.example';
    api.read = () =>
      json(
        saved({
          summary: evil,
          risks: [{ ...BRIEF.risks[0]!, title: evil, explanation: evil }],
          review_focus: [{ ...BRIEF.review_focus[0]!, reason: evil }],
          missing: [{ kind: "document", path: evil, reason: "not_found" }],
        }),
      );
    api.generate = () => json(saved({ summary: evil }, { failure: "no_api_key" }));
    const { container } = open();
    const risks = within(await screen.findByRole("region", { name: "Risk areas" }));
    fireEvent.click(risks.getByRole("button"));
    expect(screen.getAllByText(evil, { exact: false }).length).toBeGreaterThanOrEqual(5);
    await press("Regenerate");
    await block().findByRole("alert");
    expect(container.querySelector("img")).toBeNull();
    const hrefs = [
      ...block().getAllByRole("link"),
      ...within(screen.getByRole("region", { name: "Risk areas" })).queryAllByRole("link"),
      ...within(screen.getByRole("region", { name: /Review focus/ })).queryAllByRole("link"),
    ].map((a) => a.getAttribute("href"));
    expect(hrefs.length).toBeGreaterThan(1);
    for (const href of hrefs) expect(href).toMatch(/^(\/repos\/repo1\/pulls\/7\?tab=diff&file=|\/settings\/api-keys$)/);
  });
});

describe("OverviewTab: strings", () => {
  /** Every text of the catalogue with a mark in front. */
  const marked = (value: unknown, mark: string): AbstractIntlMessages =>
    Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        typeof v === "string" ? `${mark}${v}` : marked(v, mark),
      ]),
    ) as AbstractIntlMessages;

  it("AC-31: everything the brief says, banner included, comes from brief.json", async () => {
    api.read = () => json(saved({ missing: [{ kind: "no_intent" }] }, { outdated: true }));
    api.generate = () => json(saved({ missing: [{ kind: "no_intent" }] }, { outdated: true, failure: "no_api_key" }));
    render(ui({ latestReview: REVIEW }, { blast, brief: marked(brief, "§"), prReview: marked(prReview, "OTHER ") }));
    const card = await screen.findByRole("region", { name: "§PR Brief" });
    const regenerate = await within(card).findByRole("button", { name: "§Regenerate" });
    await waitFor(() => expect(regenerate).toBeEnabled());
    fireEvent.click(regenerate);
    await within(card).findByRole("alert");
    const risks = screen.getAllByRole("region", { name: "§Risk areas" }).at(-1)!;
    const focus = screen.getByRole("region", { name: /^§Review focus/ });
    fireEvent.click(within(risks).getAllByRole("button")[0]!);

    const data = new Set<string>([
      BRIEF.summary,
      REVIEW.agent_name!,
      ...BRIEF.risks.flatMap((r) => [r.title, r.explanation, ...r.file_refs]),
      ...BRIEF.review_focus.flatMap((f) => [`${f.file}:${f.line}`, f.reason]),
    ]);
    const spoken: string[] = [];
    for (const root of [card, risks, focus]) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) spoken.push(walker.currentNode.textContent!.trim());
      for (const el of [root, ...root.querySelectorAll("[aria-label],[title]")])
        spoken.push(el.getAttribute("aria-label") ?? "", el.getAttribute("title") ?? "");
    }
    const own = spoken.filter((text) => text && !data.has(text) && !/^\d+$/.test(text));
    expect(own.length).toBeGreaterThan(12);
    expect(own.filter((text) => !text.startsWith("§"))).toEqual([]);
    expect(within(card).getByText("§Request changes")).toBeInTheDocument();
  });
});
