/* ConventionsView — empty state → Run extraction → candidates → accept → Create
   skill enabled; extraction error banner. Real QueryClient + hooks; `fetch`,
   the route params, the active repo and AppShell are mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import conventions from "../../../../../../../messages/en/conventions.json";
import skills from "../../../../../../../messages/en/skills.json";
import { ToastProvider } from "@/lib/toast";
import { ConventionsView } from "./ConventionsView";

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1" }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    activeRepo: { id: "r1", name: "payments-api", full_name: "acme/payments-api", default_branch: "main" },
  }),
  useRepoNotFound: () => false,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const CANDIDATE: ConventionCandidate = {
  id: "c1",
  rule: "Always use async/await instead of .then() chains",
  evidence_path: "src/api/users.ts",
  evidence_snippet: "const user = await db.users.find(id);",
  evidence_start_line: 23,
  evidence_end_line: 23,
  confidence: 0.91,
  accepted: false,
  status: "pending",
  created_at: new Date().toISOString(),
};

function setup({ extractError }: { extractError?: boolean } = {}) {
  const calls: { method: string; url: string }[] = [];
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      if (url.endsWith("/conventions/extract")) {
        if (extractError) return json({ error: { code: "repo_not_indexed", message: "The repo is not indexed yet" } }, 409);
        return json({ items: [CANDIDATE], last_scan_at: CANDIDATE.created_at, sampled_files: ["a", "b"], dropped: 1 });
      }
      if (method === "PATCH") {
        const status = (JSON.parse(String(init?.body ?? "{}")) as { status?: string }).status ?? "accepted";
        return json({ ...CANDIDATE, status, accepted: status === "accepted" });
      }
      return json({ items: [], last_scan_at: null });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ conventions, skills }}>
        <ToastProvider>
          <ConventionsView />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls };
}

describe("ConventionsView", () => {
  it("runs extraction from the empty state, then accepts a candidate", async () => {
    const { calls } = setup();
    expect(await screen.findByText("No conventions extracted yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Run extraction" }));

    const card = await screen.findByRole("article", { name: CANDIDATE.rule });
    expect(screen.getByText(/Analysed 2 files · 1 candidate dropped/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByText(/Analysed 2 files/)).toBeNull();
    expect(screen.getByText("0 of 1 accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();

    fireEvent.click(within(card).getByRole("button", { name: "Accept" }));
    expect(await screen.findByText("1 of 1 accepted")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeEnabled();
    expect(calls.filter((c) => c.url.endsWith("/conventions/extract"))).toHaveLength(1);
    expect(calls.some((c) => c.method === "PATCH" && c.url.endsWith("/repos/r1/conventions/c1"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("shows a readable error when extraction fails", async () => {
    setup({ extractError: true });
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Extraction failed");
    expect(alert).toHaveTextContent("The repo is not indexed yet");
  });

  it("slides a rejected candidate out, and Show rejected brings it back", async () => {
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    const card = await screen.findByRole("article", { name: CANDIDATE.rule });
    expect(screen.getByRole("button", { name: "Re-scan" })).toBeInTheDocument();

    fireEvent.click(within(card).getByRole("button", { name: "Reject" }));
    // Stays (red) for a moment, then leaves the list.
    expect(await within(card).findByRole("button", { name: "Rejected" })).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("article", { name: CANDIDATE.rule })).not.toBeInTheDocument(), {
      timeout: 3000,
    });
    expect(screen.getByText("All candidates reviewed")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Show rejected (1)" }));
    expect(screen.getByRole("article", { name: CANDIDATE.rule })).toBeInTheDocument();
  });
});
