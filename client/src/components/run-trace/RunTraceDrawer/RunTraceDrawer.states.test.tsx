/* RunTraceDrawer over the real trace hook: no saved trace, a failed load, Retry,
   and unknown findings (SPEC-06 AC-34). */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { RunTrace } from "@devdigest/shared";
import runs from "../../../../messages/en/runs.json";
import { RunTraceDrawer, type RunTraceDrawerProps } from "./RunTraceDrawer";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: null, memory: null, specs: null, user: "Review" },
  tool_calls: [],
  raw_output: "",
  memory_pulled: [],
  specs_read: [],
  log: [],
};

const api = { status: 200, body: TRACE as unknown };

function renderDrawer(props: Partial<RunTraceDrawerProps> = {}) {
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify(api.body), { status: api.status }));
  const qc = new QueryClient();
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ runs }}>
        <RunTraceDrawer runId="r1" onClose={() => {}} {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("RunTraceDrawer states", () => {
  it("a 404 says that the run has no saved trace; Retry shows the one saved since", async () => {
    Object.assign(api, { status: 404, body: { error: { code: "not_found", message: "Run trace not found" } } });
    renderDrawer();
    expect(await screen.findByRole("alert")).toHaveTextContent("This run has no saved trace.");

    Object.assign(api, { status: 200, body: TRACE });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("gpt-4.1")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("any other error says that the trace could not be loaded", async () => {
    Object.assign(api, { status: 500, body: {} });
    renderDrawer();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The trace could not be loaded.");
    expect(alert).not.toHaveTextContent("no saved trace");
  });

  it("Escape closes a full-screen prompt first and the drawer only after it", async () => {
    Object.assign(api, { status: 200, body: TRACE });
    const onClose = vi.fn();
    renderDrawer({ agentName: "Security", onClose });
    fireEvent.click(await screen.findByText(runs.trace.promptAssembly));
    fireEvent.click(screen.getAllByRole("button", { name: runs.trace.prompt.fullscreen })[0]!);
    const search = screen.getByPlaceholderText(runs.trace.prompt.search);

    fireEvent.keyDown(search, { key: "Escape" });
    expect(search).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();

    const drawer = screen.getByRole("dialog", { name: /Security/ });
    fireEvent.keyDown(drawer, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("hides the findings while they are unknown and shows an empty list as none", async () => {
    Object.assign(api, { status: 200, body: TRACE });
    renderDrawer({ findings: null });
    expect(await screen.findByText("gpt-4.1")).toBeInTheDocument();
    expect(screen.queryByText("Findings")).not.toBeInTheDocument();
    expect(screen.queryByText(runs.trace.noFindings)).not.toBeInTheDocument();
    cleanup();
    renderDrawer({ findings: [] });
    expect(await screen.findByText(runs.trace.noFindings)).toBeInTheDocument();
  });
});
