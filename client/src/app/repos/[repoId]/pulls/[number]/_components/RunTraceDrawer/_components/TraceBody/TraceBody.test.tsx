/* TraceBody — Prompt assembly: the "PR intent — derived (dynamic)" block sits
   right after System when the run carried an intent (shown verbatim when
   expanded, in the full leg order), and is absent when assembly.intent is null.
   Resolved specs appear under Configuration → Specs read (AC5/AC12), with
   sizes and skips when the trace carries them (SPEC-01).
   RunTraceDrawer.test.tsx covers the drawer-level absent/present case for a
   trace without the key; this file renders TraceBody directly. */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import runs from "../../../../../../../../../../messages/en/runs.json";
import { TraceBody } from "./TraceBody";

afterEach(cleanup);

const INTENT_TEXT = "## PR intent (derived)\nAdd rate limiting to the public API.";

const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openrouter", model: "m", pr: 482, source: "local" },
  stats: { duration_ms: 1000, tokens_in: 10, tokens_out: 5, findings: 0, grounding: "0/0 passed" },
  prompt_assembly: {
    system: "You are a reviewer.",
    intent: INTENT_TEXT,
    skills: "### skill",
    memory: null,
    specs: "### specs/rate-limit.md",
    user: "Review PR #482",
  },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: ["specs/rate-limit.md"],
  log: [],
};

const renderBody = (trace: RunTrace) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ runs }}>
      <TraceBody trace={trace} findings={[]} />
    </NextIntlClientProvider>,
  );

const LEGS = [
  "System",
  "PR intent — derived (dynamic)",
  "Skills (dynamic)",
  "Memory (dynamic)",
  "Repo skeleton — repo-intel (dynamic)",
  "Project context — attached and linked documents (untrusted)",
  "Callers of changed symbols — repo-intel (dynamic)",
  "User / diff (dynamic)",
];
const legLabels = () => LEGS.filter((l) => screen.queryByText(l)).map((l) => screen.getByText(l));

describe("TraceBody — PR intent block", () => {
  it("shows the intent block after System, in leg order, with the intent text when expanded", () => {
    renderBody(TRACE);
    expect(screen.getByText("specs/rate-limit.md")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Prompt assembly"));
    const labels = legLabels();
    expect(labels.map((l) => l.textContent)).toEqual([
      "System",
      "PR intent — derived (dynamic)",
      "Skills (dynamic)",
      "Project context — attached and linked documents (untrusted)",
      "User / diff (dynamic)",
    ]);
    // DOM order matches leg order.
    for (let i = 1; i < labels.length; i++) {
      expect(labels[i - 1]!.compareDocumentPosition(labels[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }

    expect(screen.queryByText(/Add rate limiting to the public API/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("PR intent — derived (dynamic)"));
    expect(screen.getByText(/Add rate limiting to the public API/).textContent).toBe(INTENT_TEXT);
  });

  it("has no intent block when the run carried none", () => {
    renderBody({
      ...TRACE,
      prompt_assembly: { ...TRACE.prompt_assembly, intent: null, specs: null },
      specs_read: [],
    });
    fireEvent.click(screen.getByText("Prompt assembly"));
    expect(screen.getByText("System")).toBeInTheDocument();
    expect(screen.getByText("User / diff (dynamic)")).toBeInTheDocument();
    expect(screen.queryByText("PR intent — derived (dynamic)")).not.toBeInTheDocument();
  });
});

describe("TraceBody — Specs read", () => {
  it("lists what was sent with sizes and cuts, and apart from it what was skipped and why", () => {
    const reasons = ["not_found", "empty", "too_large", "unreadable", "no_clone", "over_limit"] as const;
    renderBody({
      ...TRACE,
      specs_read: ["specs/api.md", "docs/long.md"],
      context_documents: {
        read: [
          { ref: "specs/api.md", tokens: 317, cut: false },
          { ref: "docs/long.md", tokens: 19683, cut: true },
        ],
        skipped: reasons.map((reason) => ({ path: `docs/${reason}.md`, reason })),
      },
    });
    const read = within(screen.getByRole("list", { name: "Specs read" })).getAllByRole("listitem");
    expect(read.map((li) => li.textContent)).toEqual([
      "specs/api.md≈ 317 tokens",
      "docs/long.md≈ 19,683 tokenscut",
    ]);
    const skipped = within(screen.getByRole("list", { name: "Skipped" })).getAllByRole("listitem");
    expect(skipped.map((li) => li.textContent)).toEqual([
      "docs/not_found.mdnot found",
      "docs/empty.mdempty",
      "docs/too_large.mdtoo large",
      "docs/unreadable.mdunreadable",
      "docs/no_clone.mdno local clone",
      "docs/over_limit.mdover the limit",
    ]);
  });

  it("shows the paths of an older trace without sizes", () => {
    renderBody(TRACE);
    expect(screen.getByText("specs/rate-limit.md")).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).toBeNull();
    expect(screen.queryByText("Skipped")).toBeNull();
  });
});
