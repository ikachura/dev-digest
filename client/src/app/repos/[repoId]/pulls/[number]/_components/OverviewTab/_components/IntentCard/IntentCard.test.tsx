/* IntentCard — ready card (badges, scope, chips, drift, sources, footer,
   Regenerate → "Updating…"), loading, unavailable (no_model_key → Settings link
   + Generate; llm_failed → message + detail), stale banner, load error + Retry,
   a failed background refetch keeps the card, regenerate failure alert, risk
   kind read out on each chip. Real QueryClient + hooks;
   only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntentRecord, PrIntentResponse } from "@devdigest/shared";
import brief from "../../../../../../../../../../messages/en/brief.json";
import { IntentCard } from "./IntentCard";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const INTENT: PrIntentRecord = {
  pr_id: "pr1",
  intent: "Cache session lookups in Redis to cut auth latency.",
  in_scope: ["Session cache in Redis", "TTL config"],
  out_of_scope: [],
  basis: "stated",
  confidence: "high",
  risk_areas: [
    { label: "Auth surface touched", kind: "auth" },
    { label: "New dependency: ioredis", kind: "dependency" },
  ],
  unexplained_files: ["src/billing/invoice.ts", "src/billing/tax.ts"],
  sources: [
    { kind: "issue", ref: "#12", status: "used", chars: 420 },
    { kind: "description", ref: "PR body", status: "used", chars: 900 },
  ],
  model: "deepseek/deepseek-v4-flash",
  provider: "openrouter",
  cost_usd: 0.0012,
  cost_estimated: true,
  generated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
};

const ready = (patch: Partial<PrIntentResponse> = {}): PrIntentResponse => ({
  intent: INTENT,
  state: "fresh",
  error: null,
  ...patch,
});

type Handler = (method: string, url: string) => Response | Promise<Response>;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

function setup(handler: Handler, props: { hideRisks?: boolean } = {}) {
  const calls: { method: string; url: string }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      calls.push({ method, url });
      return handler(method, url);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ brief }}>
        <IntentCard prId="pr1" {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, qc };
}

describe("IntentCard", () => {
  it("renders the ready card and regenerates with the old card dimmed", async () => {
    let release: (r: Response) => void = () => {};
    const { calls } = setup((method) =>
      method === "POST" ? new Promise<Response>((res) => (release = res)) : json(ready()),
    );

    expect(await screen.findByText(INTENT.intent)).toBeInTheDocument();
    expect(screen.getByText("Stated")).toBeInTheDocument();
    expect(screen.getByText("High confidence")).toBeInTheDocument();
    expect(screen.queryByText(/Confidence is capped/)).not.toBeInTheDocument();

    const inScope = screen.getByRole("region", { name: "In scope" });
    expect(within(inScope).getByText("TTL config")).toBeInTheDocument();
    const outScope = screen.getByRole("region", { name: "Out of scope" });
    expect(within(outScope).getByText("Nothing listed")).toBeInTheDocument();

    const risks = screen.getByRole("region", { name: "Risk areas" });
    expect(within(risks).getByText("Auth surface touched")).toBeInTheDocument();
    expect(within(risks).getByText("New dependency: ioredis")).toBeInTheDocument();

    const drift = screen.getByRole("button", { name: /2 changed files look outside the stated intent/ });
    expect(drift).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(drift);
    expect(drift).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("src/billing/tax.ts")).toBeInTheDocument();

    const sources = screen.getByRole("button", { name: "Sources (2)" });
    fireEvent.click(sources);
    expect(screen.getByText("#12")).toBeInTheDocument();
    expect(screen.getAllByText("Used")).toHaveLength(2);

    expect(screen.getByText("deepseek/deepseek-v4-flash")).toBeInTheDocument();
    expect(screen.getByText("~$0.0012")).toBeInTheDocument();
    expect(screen.getByText(/^Generated /)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(await screen.findByText("Updating…")).toBeInTheDocument();
    expect(calls).toContainEqual({ method: "POST", url: expect.stringContaining("/pulls/pr1/intent/regenerate") });

    release(json(ready({ intent: { ...INTENT, intent: "Rewritten intent." } })));
    expect(await screen.findByText("Rewritten intent.")).toBeInTheDocument();
    expect(screen.queryByText("Updating…")).not.toBeInTheDocument();
  });

  it("shows the loading skeleton, then the unavailable state with Settings links and Generate", async () => {
    let release: (r: Response) => void = () => {};
    const { calls } = setup((method) =>
      method === "POST"
        ? json(ready())
        : new Promise<Response>((res) => (release = res)),
    );

    expect(screen.getByText("Deriving intent…")).toBeInTheDocument();
    release(json({ intent: null, state: "missing", error: { code: "no_model_key", message: "no key" } }));

    expect(await screen.findByText("Intent not available")).toBeInTheDocument();
    expect(screen.getByText(/No API key is set/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Add an API key" })).toHaveAttribute("href", "/settings/api-keys");
    expect(screen.getByRole("link", { name: "Choose model" })).toHaveAttribute("href", "/settings/models");

    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    expect(await screen.findByText(INTENT.intent)).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("shows the stale banner with a capped note, and Retry after a load error", async () => {
    setup(() =>
      json(
        ready({
          state: "stale",
          error: { code: "llm_failed", message: "upstream timeout" },
          intent: {
            ...INTENT,
            basis: "inferred",
            confidence: "medium",
            sources: [{ kind: "repo_doc", ref: "docs/plan.md", status: "not_found", chars: 0 }],
          },
        }),
      ),
    );
    expect(await screen.findByText(/Showing the last saved intent/)).toBeInTheDocument();
    expect(screen.getByText(/upstream timeout/)).toBeInTheDocument();
    expect(screen.getByText("Inferred")).toBeInTheDocument();
    expect(screen.getByText("Medium confidence")).toBeInTheDocument();
    expect(screen.getByText(/Confidence is capped/)).toBeInTheDocument();
    cleanup();

    let fail = true;
    setup(() => (fail ? json({ error: { code: "boom", message: "boom" } }, 500) : json(ready())));
    expect(await screen.findByText("Couldn't load the intent.")).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText(INTENT.intent)).toBeInTheDocument());
  });

  it("keeps the loaded card when a background refetch fails", async () => {
    let fail = false;
    const { qc } = setup(() => (fail ? json({ error: { code: "boom", message: "boom" } }, 500) : json(ready())));
    expect(await screen.findByText(INTENT.intent)).toBeInTheDocument();

    fail = true;
    await act(() => qc.refetchQueries({ queryKey: ["pull-intent", "pr1"] }));
    await waitFor(() => expect(qc.getQueryState(["pull-intent", "pr1"])?.status).toBe("error"));
    expect(screen.getByText(INTENT.intent)).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load the intent.")).not.toBeInTheDocument();
  });

  it("shows an alert with the error when Regenerate fails, and keeps the card", async () => {
    setup((method) =>
      method === "POST" ? json({ error: { code: "internal", message: "upstream exploded" } }, 500) : json(ready()),
    );
    expect(await screen.findByText(INTENT.intent)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't regenerate the intent.");
    expect(alert).toHaveTextContent("upstream exploded");
    expect(screen.getByText(INTENT.intent)).toBeInTheDocument();
  });

  it("llm_failed unavailable state: failure message with detail, no API-key link, Generate", async () => {
    setup(() => json({ intent: null, state: "missing", error: { code: "llm_failed", message: "rate limited" } }));
    expect(await screen.findByText("Intent not available")).toBeInTheDocument();
    expect(screen.getByText(/The model call that derives the intent failed/)).toBeInTheDocument();
    expect(screen.getByText(/rate limited/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add an API key" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Choose model" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate" })).toBeInTheDocument();
  });

  it("reads the risk kind out on each chip", async () => {
    setup(() => json(ready()));
    const risks = await screen.findByRole("region", { name: "Risk areas" });
    const items = within(risks).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Auth risk: Auth surface touched");
    expect(items[1]).toHaveTextContent("Dependency risk: New dependency: ioredis");
  });

  it("SPEC-03 AC-3: hideRisks drops the risk areas and nothing else", async () => {
    setup(() => json(ready()), { hideRisks: true });
    expect(await screen.findByText(INTENT.intent)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Risk areas" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "In scope" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /outside the stated intent/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sources (2)" })).toBeInTheDocument();
  });
});
