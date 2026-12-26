/* The list of agents on the PR page with the real hooks; only `fetch` and the router are fakes. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { RunReviewDropdown } from "./RunReviewDropdown";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const agent = (id: string, name: string, enabled = true) => ({ id, name, enabled });
let answers: Record<string, () => Response | Promise<Response>>;
let posts: unknown[];

beforeEach(() => {
  push.mockClear();
  posts = [];
  answers = {
    "/agents": () => json([agent("a1", "Security"), agent("a2", "Performance"), agent("a3", "Old Agent", false)]),
    "/agents/run-estimates": () =>
      json([{ agent_id: "a1", avg_duration_ms: 8200, avg_cost_usd: 0.06, cost_estimated: false }]),
    "/pulls/pr1/review": () => json({ pr_id: "pr1", runs: [], reviews: [], multi_agent_run_id: "m1" }),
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

function show(warnMerged = false) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <RunReviewDropdown prId="pr1" repoId="r1" warnMerged={warnMerged} />
        <p>outside</p>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}
const trigger = () => screen.getByRole("button", { name: "Run Review" });
const box = (name: RegExp) => screen.findByRole("checkbox", { name });
const runButton = (n: number) => screen.getByRole("button", { name: `Run multi-agent review (${n})` });
const panel = () => screen.queryByRole("group", { name: "Pick agents to run" });

describe("RunReviewDropdown", () => {
  it("SPEC-08 AC-1, AC-3: lists every agent with its time; enabled ones are checked; Clear", async () => {
    show();
    expect(trigger()).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger());
    expect(trigger()).toHaveAttribute("aria-expanded", "true");

    expect(await box(/^Security/)).toBeChecked();
    expect(await box(/^Performance/)).toBeChecked();
    expect(await box(/^Old Agent.*disabled/)).not.toBeChecked();
    expect(await screen.findByText("8.2s")).toBeInTheDocument();
    expect(screen.getAllByText("—")).toHaveLength(2);
    expect(within(panel()!).getByRole("link", { name: "Configure agents…" })).toHaveAttribute("href", "/agents");
    expect(runButton(2)).toBeEnabled();

    fireEvent.click(await box(/^Old Agent/));
    expect(runButton(3)).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(runButton(0)).toBeDisabled();
  });

  it("SPEC-08 AC-13: posts exactly the chosen agents and opens the new run", async () => {
    show();
    fireEvent.click(trigger());
    fireEvent.click(await box(/^Security/));
    fireEvent.click(await box(/^Old Agent/));
    fireEvent.click(runButton(2));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/repos/r1/multi-agent/m1"));
    expect(posts).toEqual([{ agentIds: ["a2", "a3"] }]);
    expect(runButton(2)).toBeDisabled(); // no second run while the page opens
  });

  it("SPEC-08 AC-13: a failed launch keeps the list and the choice, and shows the error", async () => {
    answers["/pulls/pr1/review"] = () => json({ error: { code: "internal", message: "boom" } }, 500);
    show();
    fireEvent.click(trigger());
    fireEvent.click(await box(/^Security/));
    fireEvent.click(runButton(1));
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(await box(/^Security/)).not.toBeChecked();
    expect(runButton(1)).toBeEnabled();
    expect(push).not.toHaveBeenCalled();
  });

  it("SPEC-08 AC-5, AC-7: a merged PR gets the warning, estimates fail, and the launch still works", async () => {
    answers["/agents/run-estimates"] = () => json({ error: { code: "internal", message: "no" } }, 500);
    show(true);
    fireEvent.click(trigger());
    expect(screen.getByText("Already merged — review is informational")).toBeInTheDocument();
    await box(/^Security/);
    expect(screen.getAllByText("—")).toHaveLength(3);
    fireEvent.click(runButton(2));
    await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  });

  it("Escape closes and gives the focus back, a click outside closes, and the choice stays", async () => {
    show();
    fireEvent.click(trigger());
    const security = await box(/^Security/);
    fireEvent.click(security);
    security.focus();
    // Everything in the panel is a native control, so Tab, Space and Enter work.
    const controls = [...within(panel()!).getAllByRole("checkbox"), ...within(panel()!).getAllByRole("button")];
    for (const control of controls) expect(control.tagName).toBe("BUTTON");
    fireEvent.keyDown(security, { key: "Escape" });
    expect(panel()).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();

    fireEvent.click(trigger());
    expect(await box(/^Security/)).not.toBeChecked();
    fireEvent.mouseDown(panel()!);
    expect(panel()).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText("outside"));
    expect(panel()).not.toBeInTheDocument();
  });

  it("without agents links to the page that creates them; a failed list can be read again", async () => {
    answers["/agents"] = () => json({ error: { code: "internal", message: "no" } }, 500);
    show();
    fireEvent.click(trigger());
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t load the agents.");
    answers["/agents"] = () => json([]);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "No agents yet — create one" })).toHaveAttribute("href", "/agents");
    expect(runButton(0)).toBeDisabled();
  });
});
