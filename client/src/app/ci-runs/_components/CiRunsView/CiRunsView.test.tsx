/* /ci-runs over the real hooks and a mocked API (SPEC-09 AC-32, AC-34, AC-36, AC-38,
   AC-45 to AC-47). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { CiRun, CiRunsView as View } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import ci from "../../../../../messages/en/ci.json";
import shell from "../../../../../messages/en/shell.json";
import { CiRunsView } from "./CiRunsView";

vi.mock("next/navigation", () => ({
  usePathname: () => "/ci-runs",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const run = (id: string, over: Partial<CiRun> = {}): CiRun => ({
  id,
  repo: "acme/api",
  pr_number: 7,
  agent_id: "a1",
  agent: "Security",
  ran_at: "2026-12-26T10:00:00.000Z",
  status: "succeeded",
  reason: null,
  verdict: "request_changes",
  findings_count: 3,
  cost_usd: 0.0123,
  cost_estimated: true,
  duration_ms: 8200,
  run_url: "https://github.com/acme/api/actions/runs/1",
  ...over,
});
const UNKNOWN: Partial<CiRun> = {
  pr_number: null,
  agent_id: null,
  agent: null,
  ran_at: null,
  verdict: null,
  findings_count: null,
  cost_usd: null,
  cost_estimated: false,
  duration_ms: null,
};
const view = (over: Partial<View> = {}): View => ({
  runs: [],
  has_more: false,
  installations_total: 1,
  installations: null,
  read_failures: [],
  ...over,
});

const api = { answer: view() as View, status: 200, hang: false, urls: [] as string[] };

beforeEach(() => {
  Object.assign(api, { answer: view(), status: 200, hang: false, urls: [] });
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname, search } = new URL(url);
    if (pathname !== "/ci-runs") return new Response("[]");
    api.urls.push(search);
    if (api.hang) return new Promise<Response>(() => {});
    return new Response(JSON.stringify(api.status === 200 ? api.answer : {}), { status: api.status });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ci, shell }}>
        <RepoProvider>
          <CiRunsView />
        </RepoProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const rows = () => within(screen.getByRole("table", { name: "CI runs" })).getAllByRole("row").slice(1);
const cells = (row: HTMLElement) => within(row).getAllByRole("cell").map((c) => c.textContent);
const refetch = (qc: QueryClient) => act(() => qc.refetchQueries({ queryKey: ["ci-runs"] }));

describe("CI Runs page", () => {
  it("lists the runs as sent: unknown is —, 0 stays 0, every status and reason is text", async () => {
    api.answer = view({
      runs: [
        run("r1"),
        run("r2", { status: "no_findings", verdict: "approve", findings_count: 0, cost_usd: 0, cost_estimated: false }),
        run("r3", { ...UNKNOWN, status: "running", run_url: "https://evil.example/x" }),
        run("r4", { ...UNKNOWN, status: "failed", reason: "expired" }),
      ],
    });
    renderView();
    await screen.findByRole("table", { name: "CI runs" });

    const [first, zero, unknown, failed] = rows();
    expect(cells(first!).slice(1)).toEqual([
      "acme/api", "#7", "Security", "Changes requested", "3", "~$0.0123", "8.2s", "Succeeded", "View job",
    ]);
    expect(cells(first!)[0]).toMatch(/2026/);
    expect(within(first!).getByRole("link", { name: "#7" })).toHaveAttribute("href", "https://github.com/acme/api/pull/7");
    expect(within(first!).getByRole("link", { name: "View job" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/actions/runs/1",
    );
    expect(cells(zero!).slice(4, 9)).toEqual(["Approved", "0", "$0.0000", "8.2s", "No findings"]);
    expect(cells(unknown!)).toEqual(["—", "acme/api", "—", "—", "—", "—", "—", "—", "Running", "—"]);
    expect(within(failed!).getByText("Failed")).toBeInTheDocument();
    expect(within(failed!).getByText("Result expired")).toBeInTheDocument();
  });

  it.each([
    ["invalid", "Invalid result"],
    ["repository", "Wrong repository"],
    ["commit", "Wrong commit"],
    ["run", "Wrong run"],
    ["workflow", "Wrong workflow"],
    ["pull_request", "Wrong pull request"],
    ["agent", "Agent not installed here"],
  ] as const)("shows a rejected run with the failed check %s", async (reason, text) => {
    api.answer = view({ runs: [run("r1", { status: "rejected", reason })] });
    renderView();
    expect(await screen.findByText("Rejected")).toBeInTheDocument();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("Show more asks for 50 more and keeps the loaded rows, also when that fails", async () => {
    api.answer = view({ runs: [run("r1")], has_more: true });
    renderView();
    await screen.findByRole("table");
    api.status = 500;
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
    expect(api.urls).toEqual(["?limit=50", "?limit=100"]);

    api.status = 200;
    api.answer = view({ runs: [run("r1"), run("r2")] });
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(api.urls.at(-1)).toBe("?limit=150");
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Could not refresh/)).not.toBeInTheDocument();
  });

  it("shows placeholders without numbers while the first load runs", () => {
    api.hang = true;
    renderView();
    expect(screen.getByRole("status")).toHaveTextContent("Loading CI runs…");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeDisabled();
  });

  it("shows the first-load error with Retry", async () => {
    api.status = 500;
    renderView();
    expect(await screen.findByText("Couldn’t load CI runs")).toBeInTheDocument();
    api.status = 200;
    api.answer = view({ runs: [run("r1")] });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("keeps the rows when a later read fails, and names a repository that could not be read", async () => {
    api.answer = view({ runs: [run("r1")], read_failures: [{ repo: "acme/web", message: "Bad credentials" }] });
    const qc = renderView();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t read acme/web from GitHub: Bad credentials");
    expect(rows()).toHaveLength(1);

    api.status = 500;
    await refetch(qc);
    expect(await screen.findByText(/Could not refresh/)).toBeInTheDocument();
    expect(rows()).toHaveLength(1);
  });

  it("Refresh asks GitHub at once", async () => {
    renderView();
    await screen.findByText("No CI runs yet");
    api.answer = view({ runs: [run("r1")] });
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(api.urls).toEqual(["?limit=50", "?limit=50&refresh=true"]);
  });

  it("says how to export when nothing is installed, and what starts a run when something is", async () => {
    api.answer = view({ installations_total: 0 });
    const qc = renderView();
    expect(await screen.findByText("No agent is exported yet")).toBeInTheDocument();
    expect(screen.getByText(/click “Add to CI”/)).toBeInTheDocument();

    api.answer = view();
    await refetch(qc);
    expect(await screen.findByText("No CI runs yet")).toBeInTheDocument();
    expect(screen.getByText(/first pull request in the repository will start a run/)).toBeInTheDocument();
  });

  it("shows saved runs also when nothing is installed any more", async () => {
    api.answer = view({ installations_total: 0, runs: [run("r1")] });
    renderView();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByText("No agent is exported yet")).not.toBeInTheDocument();
  });
});
