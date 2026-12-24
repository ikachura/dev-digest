/* PriorPulls — collapsed count, rows linked to GitHub, "none" vs "could not read",
   the cut-list note, and Retry. Real hook and QueryClient; only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrHistory } from "@devdigest/shared";
import blast from "../../../../../../../../../../../../messages/en/blast.json";
import { PriorPulls } from "./PriorPulls";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = (n: number, files = ["src/a.ts"]) => ({
  pr_number: n,
  title: `Change ${n}`,
  merged_at: "2026-12-08T12:00:00Z",
  author: "dev",
  files_overlap: files,
  notes: "",
});
const READY: PrHistory = { history: [], checked: 9, truncated: false, unavailable: null };

function setup(reply: () => PrHistory, repoFullName: string | null = "acme/api") {
  const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify(reply())));
  vi.stubGlobal("fetch", fetchMock);
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ blast }}>
        <PriorPulls prId="pr1" repoFullName={repoFullName} headSha="h" ready />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return fetchMock;
}
const toggle = () => screen.findByRole("button", { name: /^Prior PRs touching these files/ });

describe("PriorPulls", () => {
  it("shows the count collapsed, then the pull requests with links", async () => {
    const fetchMock = setup(() => ({ ...READY, history: [item(4, ["src/a.ts", "src/b.ts"]), item(3)] }));
    expect(screen.getByRole("status")).toHaveTextContent("Looking for prior PRs on GitHub…");

    const button = await toggle();
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/pulls\/pr1\/history$/);
    expect(button).toHaveAccessibleName("Prior PRs touching these files 2");
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();

    fireEvent.click(button);
    const rows = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Change 4");
    expect(rows[0]).toHaveTextContent("dev · merged Dec 8, 2026 · 2 shared files");
    expect(rows[1]).toHaveTextContent("1 shared file");
    expect(within(rows[0]!).getByRole("link", { name: "Open #4 Change 4 on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/pull/4",
    );
    expect(screen.queryByText(/matches may be missing/)).not.toBeInTheDocument();
  });

  it("opens a long list in one step and says when it was cut", async () => {
    setup(() => ({ ...READY, checked: 50, truncated: true, history: [1, 2, 3, 4, 5, 6, 7].map((n) => item(n)) }), null);
    fireEvent.click(await toggle());
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: "Show all 7 pull requests" }));
    expect(screen.getAllByRole("listitem")).toHaveLength(7);
    expect(screen.getByText(/^50 earlier merged PRs compared\. Not all PRs or files were read/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument(); // repo name unknown
  });

  it("does not claim none when the comparison was cut", async () => {
    setup(() => ({ ...READY, checked: 3, truncated: true }));
    expect(await screen.findByText(/^No match in the 3 earlier merged PRs compared\./)).toBeInTheDocument();
    cleanup();
    setup(() => ({ ...READY, checked: 0, truncated: true }));
    expect(await screen.findByText(/^Unknown: only the latest merged PRs are read/)).toBeInTheDocument();
    expect(screen.queryByText(/No earlier merged PR touched/)).not.toBeInTheDocument();
  });

  it("offers Retry when the request itself fails", async () => {
    setup(() => {
      throw new Error("offline");
    });
    expect(await screen.findByRole("status")).toHaveTextContent("Looking for");
    expect(await screen.findByText("Could not read prior PRs from GitHub.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("tells none from could-not-read, and retries", async () => {
    let reply: PrHistory = { history: [], unavailable: "github_error" };
    setup(() => reply);
    expect(await screen.findByText("Could not read prior PRs from GitHub.")).toBeInTheDocument();
    expect(screen.queryByText(/No earlier merged PR/)).not.toBeInTheDocument();

    reply = READY;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No earlier merged PR touched these files.")).toBeInTheDocument();
    cleanup();

    setup(() => ({ history: [], unavailable: "no_token" }));
    expect(await screen.findByText("Add a GitHub token in Settings to see prior PRs.")).toBeInTheDocument();
  });
});
