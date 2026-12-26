/* The Configure page over the real hooks; only `fetch`, the router and the app frame are fakes. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { ConfigureRunView } from "./ConfigureRunView";

const nav = vi.hoisted(() => ({ query: "", push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push }),
  useParams: () => ({ repoId: "r1" }),
  useSearchParams: () => new URLSearchParams(nav.query),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => children }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const boom = () => json({ error: { code: "internal", message: "boom" } }, 500);
const pr = (id: string, number: number, updated_at: string, status = "needs_review") => ({
  id,
  number,
  title: `Title ${number}`,
  updated_at,
  status,
});
const agent = (id: string, name: string, enabled = true) => ({ id, name, enabled, description: `About ${name}` });

let answers: Record<string, () => Response>;
let posts: unknown[];

beforeEach(() => {
  nav.query = "";
  nav.push.mockClear();
  posts = [];
  answers = {
    "/repos/r1/pulls": () =>
      json([pr("p1", 1, "2026-12-01T00:00:00Z"), pr("p2", 2, "2026-12-20T00:00:00Z", "merged")]),
    "/agents": () => json([agent("a1", "Security"), agent("a2", "Performance"), agent("a3", "Old Agent", false)]),
    "/agents/run-estimates": () =>
      json([
        { agent_id: "a1", avg_duration_ms: 8200, avg_cost_usd: 0.06, cost_estimated: false },
        { agent_id: "a2", avg_duration_ms: 7400, avg_cost_usd: 0.05, cost_estimated: true },
      ]),
    "/pulls/p1/review": () => json({ pr_id: "p1", runs: [], reviews: [], multi_agent_run_id: "m1" }),
    "/pulls/p2/review": boom,
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") posts.push(JSON.parse(String(init.body)));
      return answers[new URL(url).pathname]!();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <ConfigureRunView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}
const select = () => screen.findByRole("combobox", { name: /Pull request/ });
const box = (name: RegExp) => screen.findByRole("checkbox", { name });
const runButton = (n: number) => screen.getByRole("button", { name: `Run multi-agent review (${n})` });
const WARNING = "Already merged — review is informational";

describe("Configure run page", () => {
  it("SPEC-08 AC-2, AC-4, AC-6, AC-7: a PR first, then agents, totals that follow the choice, and the launch", async () => {
    show();
    const prs = await select();
    expect(within(prs).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Select a pull request…",
      "#2 · Title 2",
      "#1 · Title 1",
    ]);
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
    // The step numbers are decoration.
    for (const number of ["1", "2"]) expect(screen.getByText(number)).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(runButton(2)).toBeDisabled();

    fireEvent.change(prs, { target: { value: "p1" } });
    expect(await box(/^Security.*About Security/)).toBeChecked();
    expect(await box(/^Old Agent.*disabled/)).not.toBeChecked();
    expect(await screen.findByText("8.2s · $0.0600")).toBeInTheDocument();
    expect(screen.getByText("— · —")).toBeInTheDocument();
    expect(screen.getByText("≈ 8.2s · ~$0.1100 · in parallel")).toBeInTheDocument();
    expect(screen.queryByText(/without an estimate/)).not.toBeInTheDocument();
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();

    fireEvent.click(await box(/^Old Agent/));
    expect(screen.getByText("1 agent without an estimate")).toBeInTheDocument();
    fireEvent.click(await box(/^Security/));
    expect(screen.getByText("≈ 7.4s · ~$0.0500 · in parallel")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select all" }));

    fireEvent.click(runButton(3));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/repos/r1/multi-agent/m1"));
    expect(posts).toEqual([{ agentIds: ["a1", "a2", "a3"] }]);
  });

  it("SPEC-08 AC-5, AC-13, AC-16: the address chooses; a merged PR warns; a failed launch keeps the choice", async () => {
    nav.query = "pr=p2&agents=a3,gone";
    answers["/agents/run-estimates"] = boom;
    show();
    expect(await select()).toHaveValue("p2");
    expect(await box(/^Old Agent/)).toBeChecked();
    expect(await box(/^Security/)).not.toBeChecked();
    expect(screen.getByText(WARNING)).toBeInTheDocument();
    expect(screen.getByText("≈ — · — · in parallel")).toBeInTheDocument();

    fireEvent.click(runButton(1));
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(posts).toEqual([{ agentIds: ["a3"] }]);
    expect(await select()).toHaveValue("p2");
    expect(await box(/^Old Agent/)).toBeChecked();
    expect(nav.push).not.toHaveBeenCalled();

    // The error belongs to that launch, not to the next PR.
    fireEvent.change(await select(), { target: { value: "p1" } });
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });

  it("SPEC-08 AC-2: an unknown PR in the address means none chosen", async () => {
    nav.query = "pr=gone";
    show();
    expect(await select()).toHaveValue("");
    expect(screen.getByText("Pick a pull request first")).toBeInTheDocument();
  });

  it("SPEC-08 AC-36: a failed first load has Retry; a failed refresh keeps the data and says so", async () => {
    const good = answers["/agents"]!;
    answers["/agents"] = boom;
    const qc = show();
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Run multi-agent/ })).not.toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");

    answers["/agents"] = good;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.change(await select(), { target: { value: "p1" } });

    answers["/agents"] = boom;
    await act(() => qc.refetchQueries({ queryKey: ["agents"] }));
    expect(await screen.findByText(/Couldn’t refresh/)).toBeInTheDocument();
    expect(await box(/^Security/)).toBeChecked();
  });

  it("SPEC-08 AC-38: no PRs and no agents are said, with links", async () => {
    answers["/repos/r1/pulls"] = () => json([]);
    answers["/agents"] = () => json([]);
    show();
    expect(await screen.findByRole("link", { name: "Open the pull request list" })).toHaveAttribute(
      "href",
      "/repos/r1/pulls",
    );
    expect(screen.getByRole("link", { name: "No agents yet — create one" })).toHaveAttribute("href", "/agents");
    expect(runButton(0)).toBeDisabled();
  });
});
