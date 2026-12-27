/* /agents/:id — the Stats tab in the address: the frame must not sync pull requests
   there (SPEC-06 AC-2, AC-37, AC-42) and another agent keeps the period. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentStats } from "@devdigest/shared";
import { RepoProvider } from "@/lib/repo-context";
import { ToastProvider } from "@/lib/toast";
import agentMetrics from "../../../../messages/en/agentMetrics.json";
import agents from "../../../../messages/en/agents.json";
import ci from "../../../../messages/en/ci.json";
import context from "../../../../messages/en/context.json";
import evalRuns from "../../../../messages/en/evalRuns.json";
import runs from "../../../../messages/en/runs.json";
import shell from "../../../../messages/en/shell.json";
import { view } from "@/components/eval-runs/test-fixtures";
import AgentEditorPage from "./page";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "ag1" }),
  usePathname: () => "/agents/ag1",
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));

const agent = (id: string, name: string): Agent => ({
  id,
  name,
  description: "",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "p",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
});
const AGENTS = [agent("ag1", "Security"), agent("ag2", "Performance")];
const REPO = { id: "r1", full_name: "acme/api", default_branch: "main", last_polled_at: null };
const STATS: Partial<AgentStats> = {
  period: { start: "2026-11-26T12:00:00.000Z", end: "2026-12-26T12:00:00.000Z" },
  runs: 0,
};

const EVALS = view({ has_runs: false });

const api = { agentStatus: 200, urls: [] as string[] };

beforeEach(() => {
  Object.assign(api, { agentStatus: 200, urls: [] });
  nav.query = "";
  nav.push.mockClear();
  nav.replace.mockClear();
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname } = new URL(url);
    api.urls.push(pathname);
    if (pathname === "/agents/ag1") return new Response(JSON.stringify(AGENTS[0]), { status: api.agentStatus });
    if (pathname === "/agents/ag1/evals") return new Response(JSON.stringify(EVALS));
    if (pathname === "/agents/ag1/stats") return new Response(JSON.stringify(STATS));
    if (pathname === "/agents") return new Response(JSON.stringify(AGENTS));
    return new Response(JSON.stringify(pathname === "/repos" ? [REPO] : []));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage(query: string) {
  nav.query = query;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents, agentMetrics, ci, context, evalRuns, runs, shell }}>
        <ToastProvider>
          <RepoProvider>
            <AgentEditorPage />
          </RepoProvider>
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const pullsRequests = () => api.urls.filter((u) => u === "/repos/r1/pulls").length;
const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));

describe("Agent editor page", () => {
  it("tab=stats shows only the Stats tab, without a PR sync, and keeps it when a refresh of the agent fails", async () => {
    const qc = renderPage("tab=stats&period=1d");
    expect(await screen.findByText("No runs in this period")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save agent" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Skills" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Project context" })).not.toBeInTheDocument();
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
    await settle();
    expect(pullsRequests()).toBe(0);

    api.agentStatus = 500;
    await act(() => qc.refetchQueries({ queryKey: ["agent", "ag1"] }));
    expect(qc.getQueryState(["agent", "ag1"])?.status).toBe("error");
    expect(screen.getByText("No runs in this period")).toBeInTheDocument();
    expect(screen.queryByText("Couldn’t load this agent")).not.toBeInTheDocument();
  });

  it("the error screen of tab=stats does not sync pull requests either", async () => {
    api.agentStatus = 404; // not retried
    renderPage("tab=stats");
    expect(await screen.findByText("Couldn’t load this agent")).toBeInTheDocument();
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
    await settle();
    expect(pullsRequests()).toBe(0);
  });

  it("tab=evals opens the Evals tab, without a PR sync", async () => {
    renderPage("tab=evals");
    expect(await screen.findByRole("heading", { name: /Eval cases/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save agent" })).not.toBeInTheDocument();
    expect(await screen.findByText("acme/api")).toBeInTheDocument();
    await settle();
    expect(pullsRequests()).toBe(0);
  });

  it("tab=ci opens the CI tab", async () => {
    renderPage("tab=ci");
    expect(await screen.findByRole("heading", { name: "CI deployment" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save agent" })).not.toBeInTheDocument();
  });

  it("the other tabs still sync pull requests", async () => {
    renderPage("");
    expect(await screen.findByRole("button", { name: "Save agent" })).toBeInTheDocument();
    await waitFor(() => expect(pullsRequests()).toBeGreaterThan(0));
  });

  it("another agent keeps the tab and the period", async () => {
      renderPage("tab=stats&period=custom&from=2026-12-01&to=2026-12-05");
    fireEvent.click(await screen.findByText("Performance"));
    expect(nav.push).toHaveBeenCalledWith("/agents/ag2?tab=stats&period=custom&from=2026-12-01&to=2026-12-05", {
      scroll: false,
    });
  });
});
