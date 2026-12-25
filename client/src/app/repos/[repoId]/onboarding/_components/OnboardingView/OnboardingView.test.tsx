/* OnboardingView — SPEC-02 page: states, banners, five sections, polling, links and
   copying. Real QueryClient and hooks; `fetch`, the route, the active repository and
   AppShell are mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Onboarding, OnboardingState } from "@devdigest/shared";
import onboarding from "../../../../../../../messages/en/onboarding.json";
import common from "../../../../../../../messages/en/common.json";
import { ToastProvider } from "@/lib/toast";
import { OnboardingView } from "./OnboardingView";

const repo = vi.hoisted(() => ({ notFound: false }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "r1" }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/mermaid-diagram", () => ({
  MermaidDiagram: ({ chart }: { chart: string }) => <div data-testid="diagram">{chart}</div>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    activeRepo: { id: "r1", name: "shop", full_name: "acme/shop", default_branch: "main" },
  }),
  useRepoNotFound: () => repo.notFound,
}));

const FULL: Onboarding = {
  reason: null,
  commit: "abc123",
  generated_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
  index: { files: 1234, source_files: 1234, warning: null },
  overview: {
    text: "The shop is a `fastify` API.",
    diagram: 'flowchart LR\n  n0["API"]',
    dependencies: ["fastify"],
    folders: ["src"],
    routes: 7,
  },
  critical_paths: [
    { path: "src/users.ts", text: "Serves users.", fact: { kind: "entry", routes: ["GET /users"], crons: [] } },
  ],
  commands: ["pnpm install", "pnpm run dev"],
  reading_path: [
    { path: "src/app.ts", text: "Starts the server.", fact: null },
    { path: "src/a b#.ts", text: null, fact: null },
  ],
  first_tasks: [{ path: "src/db.ts", text: "Add a pool.", fact: { kind: "comment", line: 3, text: "TODO pool" } }],
  missing: [],
};
const SKELETON: Onboarding = {
  ...FULL,
  reason: "index_off",
  commit: null,
  index: null,
  overview: { text: null, diagram: null, dependencies: ["fastify", "zod"], folders: ["src", "test"], routes: null },
  critical_paths: [],
  reading_path: [],
  first_tasks: [],
  missing: ["critical_paths", "reading_path", "first_tasks"],
};
const NONE: OnboardingState = {
  tour: null, unavailable: null, generating: false, outdated: false, failure: null,
};
const withTour = (tour: Partial<Onboarding>, state: Partial<OnboardingState> = {}): OnboardingState => ({
  ...NONE, tour: { ...FULL, ...tour }, ...state,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** `get` and `post` answer the two routes; `get` can change between calls. */
function setup(opts: { get: () => unknown; post?: () => unknown }) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push(method);
      const result = await (method === "POST" ? opts.post!() : opts.get());
      return result instanceof Response ? result : json(result);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ onboarding, common }}>
        <ToastProvider>
          <OnboardingView />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { posts: () => calls.filter((m) => m === "POST").length };
}

const section = (name: string) => screen.findByRole("region", { name });

beforeEach(() => {
  repo.notFound = false;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("without a tour", () => {
  it("AC-4: loading, then a load error with Retry", async () => {
    let fail = true;
    setup({ get: () => (fail ? json({ error: { code: "x", message: "Database is down" } }, 500) : NONE) });
    expect(screen.getByRole("status", { name: "Loading the onboarding tour" })).toBeInTheDocument();
    expect(await screen.findByText("Database is down")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByRole("button", { name: "Generate onboarding tour" })).toBeInTheDocument();
  });

  it("AC-4: an unknown repository", () => {
    repo.notFound = true;
    setup({ get: () => NONE });
    expect(screen.getByText(common.repoNotFound.title)).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Generate onboarding tour" })).toBeNull();
  });

  it("AC-3, AC-12: only a press generates; the button is disabled while the request is pending", async () => {
    let answer: (state: OnboardingState) => void = () => {};
    const { posts } = setup({
      get: () => NONE,
      post: () => new Promise((resolve) => (answer = resolve)),
    });
    const button = await screen.findByRole("button", { name: "Generate onboarding tour" });
    expect(posts()).toBe(0);
    fireEvent.click(button);
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
    await waitFor(() => expect(posts()).toBe(1));
    answer(withTour({}));
    expect(await section("Architecture overview")).toHaveTextContent("The shop is a fastify API.");
    expect(posts()).toBe(1);
  });

  it.each([
    ["no_clone", "The repository has no local clone."],
    ["no_source_files", "The local clone has no JavaScript or TypeScript files."],
  ] as const)("AC-6: %s explains why, without a Generate button", async (unavailable, text) => {
    setup({ get: () => ({ ...NONE, unavailable }) });
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("a saved tour", () => {
  it("AC-2, AC-26: name, time, number of files, five sections in order and working contents links", async () => {
    setup({ get: () => withTour({ commands: [] }) });
    expect(await screen.findByRole("heading", { level: 1, name: "Onboarding for shop" })).toBeInTheDocument();
    expect(screen.getByText(/index of 1,234 files · last refreshed 2 hours ago/)).toBeInTheDocument();
    const titles = [
      "Architecture overview", "Critical paths", "How to run locally", "Guided reading path", "First tasks",
    ];
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-labelledby")).length).toBe(5);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(titles);
    const links = within(screen.getByRole("navigation", { name: "On this page" })).getAllByRole("link");
    expect(links.map((l) => l.textContent)).toEqual(titles);
    links.forEach((link, i) => {
      const target = document.getElementById(link.getAttribute("href")!.slice(1));
      expect(target).toBe(screen.getAllByRole("region")[i]);
    });
    // every section with model text is marked; commands never have any
    for (const title of titles) {
      const mark = within(await section(title)).queryByText("Written by AI");
      expect(Boolean(mark)).toBe(title !== "How to run locally");
    }
  });

  it("AC-12: a generation found after a reload keeps the tour and disables the button", async () => {
    setup({ get: () => withTour({}, { generating: true }) });
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.getByText(/Generating the tour/)).toBeInTheDocument();
    expect(screen.getByText("Serves users.")).toBeInTheDocument();
  });

  it("AC-12: an open page sees a generation started elsewhere, and then the new tour, by itself", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state = withTour({});
    const { posts } = setup({ get: () => state });
    expect(await screen.findByRole("button", { name: "Regenerate" })).toBeEnabled();
    state = withTour({}, { generating: true });
    await act(() => vi.advanceTimersByTimeAsync(10_100));
    expect(await screen.findByRole("button", { name: "Generating…" })).toBeDisabled();
    state = withTour({ overview: { ...FULL.overview, text: "A newer text." } });
    await act(() => vi.advanceTimersByTimeAsync(3_100));
    expect(await screen.findByText("A newer text.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
    expect(posts()).toBe(0);
  });

  it("AC-11: a failed regeneration is an alert above the unchanged tour", async () => {
    setup({ get: () => withTour({}), post: () => withTour({}, { failure: "model_timeout" }) });
    fireEvent.click(await screen.findByRole("button", { name: "Regenerate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The model did not answer in time.");
    expect(screen.getByText("Serves users.")).toBeInTheDocument();
  });

  it("AC-11: a refused request is shown too", async () => {
    setup({
      get: () => withTour({}),
      post: () => json({ error: { code: "rate_limited", message: "Rate limit exceeded" } }, 429),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Regenerate" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Rate limit exceeded");
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
  });

  it("AC-13, AC-14: hints that the tour is out of date and warns about missing files", async () => {
    setup({
      get: () =>
        withTour(
          { index: { files: 5000, source_files: 6001, warning: ["over_limit", "too_large", "incomplete"] } },
          { outdated: true },
        ),
    });
    expect(await screen.findByText("This tour can be out of date")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
    const warning = screen.getByText("The index covers 5,000 of 6,001 source files").parentElement!;
    expect(warning).toHaveTextContent("The index stops at 5,000 files.");
    expect(warning).toHaveTextContent("Files over 400 KB are left out.");
    expect(warning).toHaveTextContent("The last index run did not finish everything.");
  });

  it("AC-14: numbers alone when no reason is known; nothing when nothing is missing", async () => {
    setup({ get: () => withTour({ index: { files: 3, source_files: 4, warning: [] } }) });
    const warning = (await screen.findByText("The index covers 3 of 4 source files")).parentElement!;
    expect(warning).toHaveTextContent(/^The index covers 3 of 4 source files$/);
    cleanup();
    setup({ get: () => withTour({}) });
    await section("First tasks");
    expect(screen.queryByText(/The index covers/)).toBeNull();
    expect(screen.queryByText("This tour can be out of date")).toBeNull();
    expect(screen.queryByText("Made without AI")).toBeNull();
  });

  it("AC-9, AC-15, AC-24, AC-26: a skeleton names its reason and shows facts, no AI marks", async () => {
    setup({ get: () => withTour(SKELETON) });
    expect(await screen.findByText("Made without AI")).toBeInTheDocument();
    expect(screen.getByText(/The code index is switched off\./)).toBeInTheDocument();
    expect(screen.queryByText("Written by AI")).toBeNull();
    const overview = await section("Architecture overview");
    expect(overview).toHaveTextContent("fastify, zod");
    expect(overview).toHaveTextContent("src, test");
    expect(within(overview).queryByText("HTTP routes")).toBeNull();
    for (const title of ["Critical paths", "Guided reading path", "First tasks"]) {
      expect(await section(title)).toHaveTextContent("The index data for this section is missing.");
    }
    cleanup();
    setup({ get: () => withTour({ ...FULL, reason: "model_failed", overview: { ...FULL.overview, text: null, diagram: null } }) });
    expect(await section("Architecture overview")).toHaveTextContent("HTTP routes7");
  });

  it("AC-24: two empty sections with different explanations in one tour", async () => {
    setup({
      get: () => withTour({ critical_paths: [], first_tasks: [], commands: [], missing: ["first_tasks"] }),
    });
    expect(await section("Critical paths")).toHaveTextContent("Nothing was found: no routes");
    expect(await section("First tasks")).toHaveTextContent("The index data for this section is missing.");
    expect(await section("How to run locally")).toHaveTextContent("Nothing was found");
  });

  it("AC-23: files without model text show the found fact; a reading path file only its path", async () => {
    setup({
      get: () =>
        withTour({
          critical_paths: [
            { path: "a.ts", text: null, fact: { kind: "entry", routes: ["GET /a", "POST /a"], crons: ["0 * * * *"] } },
            { path: "b.ts", text: null, fact: { kind: "chain", files: ["a.ts", "b.ts"] } },
          ],
          first_tasks: [
            { path: "c.ts", text: null, fact: { kind: "comment", line: 12, text: "FIXME slow" } },
            { path: "d.ts", text: null, fact: { kind: "no_test" } },
          ],
        }),
    });
    const critical = await section("Critical paths");
    expect(critical).toHaveTextContent("Routes: GET /a, POST /a");
    expect(critical).toHaveTextContent("Cron jobs: 0 * * * *");
    expect(critical).toHaveTextContent("Import chain: a.ts → b.ts");
    const tasks = await section("First tasks");
    expect(tasks).toHaveTextContent("Line 12: FIXME slow");
    expect(tasks).toHaveTextContent("No test file imports it");
    const items = within(await section("Guided reading path")).getAllByRole("listitem");
    expect(items.map((i) => i.textContent)).toEqual(["1src/app.tsStarts the server.", "2src/a b#.ts"]);
  });

  it("AC-19: copies exactly the command and says so, or says that it failed", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    setup({ get: () => withTour({}) });
    const button = await screen.findByRole("button", { name: "Copy command: pnpm run dev" });
    fireEvent.click(button);
    expect(await screen.findByText("Command copied")).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith("pnpm run dev");
    writeText.mockRejectedValue(new Error("denied"));
    fireEvent.click(button);
    expect(await screen.findByText("Couldn’t copy the command")).toBeInTheDocument();
  });

  it("AC-25: files open on GitHub at the tour commit in a new tab", async () => {
    setup({ get: () => withTour({}) });
    const open = await screen.findByRole("link", { name: "Open src/users.ts on GitHub" });
    expect(open).toHaveAttribute("href", "https://github.com/acme/shop/blob/abc123/src/users.ts");
    expect(screen.getByRole("link", { name: "src/a b#.ts" })).toHaveAttribute(
      "href",
      "https://github.com/acme/shop/blob/abc123/src/a%20b%23.ts",
    );
    const task = screen.getByRole("link", { name: "src/db.ts" });
    for (const link of [open, task]) {
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
    }
  });

  it("AC-25: a tour without a commit has no Open buttons and no file links", async () => {
    setup({ get: () => withTour({ commit: null }) });
    await section("Critical paths");
    expect(screen.getAllByRole("link")).toHaveLength(5); // the contents only
  });

  it("AC-28: model and repository text cannot add an image, HTML or a link", async () => {
    const hostile = "![x](https://e.tld/a.png) <img src=x> [y](https://e.tld) https://e.tld `ok`";
    const fact = { kind: "comment", line: 1, text: hostile } as const;
    setup({
      get: () =>
        withTour({
          commit: null,
          overview: { ...FULL.overview, text: hostile, diagram: null },
          critical_paths: [{ path: hostile, text: hostile, fact: null }],
          first_tasks: [{ path: "a.ts", text: null, fact }],
        }),
    });
    expect((await section("Architecture overview")).textContent).toContain("![x](https://e.tld/a.png) <img src=x>");
    expect(document.querySelector("img")).toBeNull();
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(document.querySelectorAll("code").length).toBeGreaterThan(0);
  });

  it("AC-15, AC-16: the diagram is shown when there is one; without it the text stays", async () => {
    setup({ get: () => withTour({}) });
    expect(await screen.findByTestId("diagram")).toHaveTextContent("flowchart LR");
    cleanup();
    setup({ get: () => withTour({ overview: { ...FULL.overview, diagram: null } }) });
    expect(await section("Architecture overview")).toHaveTextContent("The shop is a fastify API.");
    expect(screen.queryByTestId("diagram")).toBeNull();
  });
});
