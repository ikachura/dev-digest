import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../messages/en/agents.json";
import contextMessages from "../../../../../../messages/en/context.json";
import { ToastProvider } from "../../../../../lib/toast";
import ciMessages from "../../../../../../messages/en/ci.json";
import metricsMessages from "../../../../../../messages/en/agentMetrics.json";

// Mock the data hooks so the editor renders without a network/query client.
vi.mock("../../../../../lib/hooks/agents", () => ({
  useUpdateAgent: () => ({ mutate: vi.fn(), isPending: false, isSuccess: false, data: undefined }),
  useDeleteAgent: () => ({ mutate: vi.fn(), reset: vi.fn(), isPending: false, error: null }),
  useProviderModels: () => ({ data: [{ id: "gpt-4.1", provider: "openai" }] }),
  useAgentSkills: () => ({ data: [], isLoading: false, error: null }),
  useSetAgentSkills: () => ({ mutate: vi.fn() }),
}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/agents/ag1",
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("tab=stats"),
}));
vi.mock("../../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: [], isLoading: false, error: null }),
}));

import { AgentEditor } from "./AgentEditor";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
      <ToastProvider>{ui}</ToastProvider>
    </NextIntlClientProvider>,
  );
}

describe("A2 Agent Editor (smoke)", () => {
  it("renders the Config tab fields", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="config" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Save agent")).toBeInTheDocument();
  });

  it("registers the Skills tab and renders it for tab=skills", () => {
    renderWithIntl(<AgentEditor agent={AGENT} tab="skills" onTab={() => {}} />);
    expect(screen.getByText("Config")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Skills" })).toBeInTheDocument();
    expect(screen.getByText("No skills yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open the Skills library/ })).toHaveAttribute("href", "/skills");
    expect(screen.queryByText("Save agent")).toBeNull();
  });

  it("registers the Context tab and renders it for tab=context", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("[]"))); // GET /repos
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, context: contextMessages }}>
          <ToastProvider>
            <AgentEditor agent={AGENT} tab="context" onTab={() => {}} />
          </ToastProvider>
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Context")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Project context" })).toBeInTheDocument();
    expect(screen.getByText(/Order matters/)).toHaveTextContent("## Project context");
    expect(await screen.findByText("No active repository")).toBeInTheDocument();
    expect(screen.queryByText("Save agent")).toBeNull();
  });

  it("registers the Stats tab and renders it for tab=stats, without the Config form", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {}))); // still loading
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, agentMetrics: metricsMessages }}>
          <AgentEditor agent={AGENT} tab="stats" onTab={() => {}} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "30 days" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByText("Save agent")).toBeNull();
  });

  it("registers the CI tab and renders it for tab=ci", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {}))); // still loading
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, ci: ciMessages }}>
          <AgentEditor agent={AGENT} tab="ci" onTab={() => {}} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("CI")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "CI deployment" })).toBeInTheDocument();
    expect(screen.queryByText("Save agent")).toBeNull();
  });

  it("registers the Evals tab between Context and Stats and renders it for tab=evals", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {}))); // still loading
    render(
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ agents: messages, agentMetrics: metricsMessages }}>
          <AgentEditor agent={AGENT} tab="evals" onTab={() => {}} />
        </NextIntlClientProvider>
      </QueryClientProvider>,
    );
    const labels = screen.getAllByRole("button").map((b) => b.textContent);
    expect(labels.slice(labels.indexOf("Context"), labels.indexOf("Stats") + 1)).toEqual(["Context", "Evals", "Stats"]);
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(screen.queryByText("Save agent")).toBeNull();
  });
});
