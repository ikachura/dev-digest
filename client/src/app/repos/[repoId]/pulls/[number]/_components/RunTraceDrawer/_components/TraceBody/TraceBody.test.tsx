/* TraceBody — Prompt assembly: the "PR intent — derived (dynamic)" block sits
   right after System when the run carried an intent (shown verbatim when
   expanded, in the full leg order), and is absent when assembly.intent is null.
   Resolved specs appear under Configuration → Specs read (AC5/AC12).
   RunTraceDrawer.test.tsx covers the drawer-level absent/present case for a
   trace without the key; this file renders TraceBody directly. */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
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
  "Project context (dynamic)",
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
      "Project context (dynamic)",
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
