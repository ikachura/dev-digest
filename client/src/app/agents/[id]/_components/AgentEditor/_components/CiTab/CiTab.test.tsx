/* The CI tab over the real hooks and a mocked API (SPEC-09 AC-1, AC-39 to AC-42,
   AC-45 to AC-47). The wizard is replaced by a stub that shows the props it got. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, CiInstallation, CiRunsView } from "@devdigest/shared";
import { useAgent } from "@/lib/hooks/agents";
import { ToastProvider } from "@/lib/toast";
import ci from "../../../../../../../../messages/en/ci.json";
import { CiTab } from "./CiTab";

const wizard = vi.hoisted(() => ({ props: null as null | Record<string, unknown> }));
vi.mock("./_components/ExportWizard", () => ({
  ExportWizard: ({ agent, onClose, ...props }: { agent: { id: string }; onClose: () => void }) => {
    wizard.props = props;
    return (
      <div role="dialog" aria-label={`Export ${agent.id}`}>
        <button onClick={onClose}>Close</button>
      </div>
    );
  },
}));

const AGENT: Agent = {
  id: "a1",
  name: "Security Reviewer",
  description: "",
  provider: "openrouter",
  model: "m",
  system_prompt: "p",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 4,
};

const installation = (id: string, over: Partial<CiInstallation> = {}): CiInstallation => ({
  id,
  agent_id: "a1",
  repo: `acme/${id}`,
  target_type: "gha",
  installed_at: "2026-12-20T10:00:00.000Z",
  agent_version: 3,
  last_accepted_version: null,
  triggers: ["opened", "synchronize"],
  post_as: "github_review",
  pr_url: null,
  update_available: false,
  replaced_by: null,
  active: false,
  last_run: null,
  ...over,
});
const view = (installations: CiInstallation[] = [], over: Partial<CiRunsView> = {}): CiRunsView => ({
  runs: [],
  has_more: false,
  installations_total: installations.length,
  installations,
  read_failures: [],
  ...over,
});

const api = {
  view: view(),
  status: 200,
  putStatus: 200,
  agent: AGENT,
  gets: [] as string[],
  puts: [] as unknown[],
  /** Held saves, in the order they reached the server. */
  held: [] as (() => void)[],
  holdPut: false,
  /** `meta` of each failed save, as the app's global error toast sees it. */
  failedMeta: [] as unknown[],
};

beforeEach(() => {
  Object.assign(api, {
    view: view(), status: 200, putStatus: 200, agent: AGENT, gets: [], puts: [], held: [], holdPut: false, failedMeta: [],
  });
  wizard.props = null;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const { pathname, search } = new URL(url);
    if (init?.method === "PUT") {
      api.puts.push(JSON.parse(String(init.body)));
      if (api.holdPut) await new Promise<void>((resolve) => api.held.push(resolve));
      if (api.putStatus !== 200)
        return new Response(JSON.stringify({ error: { message: "No rights" } }), { status: api.putStatus });
      api.agent = { ...api.agent, ...JSON.parse(String(init.body)) };
      return new Response(JSON.stringify(api.agent));
    }
    if (pathname === "/agents/a1") return new Response(JSON.stringify(api.agent));
    api.gets.push(`${pathname}${search}`);
    return new Response(JSON.stringify(api.status === 200 ? api.view : {}), { status: api.status });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** As on the page: the tab gets the agent from the agent query. */
function Harness() {
  const { data } = useAgent("a1");
  return data ? <CiTab agent={data} /> : null;
}

function renderTab() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
    mutationCache: new MutationCache({ onError: (_e, _v, _c, mutation) => api.failedMeta.push(mutation.meta) }),
  });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ci }}>
        <ToastProvider>
          <Harness />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

const row = (repo: string) => screen.getByRole("group", { name: repo });
const button = (name: string) => screen.getByRole("button", { name });
const failOn = () => screen.getByRole("combobox", { name: /Fail CI on/ }) as HTMLSelectElement;

describe("CI tab", () => {
  it("counts the active installations and shows each with its versions and one status", async () => {
    api.view = view([
      installation("waiting", { pr_url: "https://github.com/acme/waiting/pull/2" }),
      installation("old", {
        replaced_by: "Perf",
        update_available: true,
        last_accepted_version: 2,
        last_run: { status: "succeeded", ran_at: "2026-12-21T10:00:00.000Z", run_url: "https://github.com/x" },
      }),
      installation("live", {
        active: true,
        last_accepted_version: 3,
        last_run: { status: "failed", ran_at: null, run_url: "https://github.com/x" },
      }),
    ]);
    renderTab();
    expect(await screen.findByText("Active in 1 repo")).toBeInTheDocument();
    expect(api.gets).toEqual(["/ci-runs?agent_id=a1&limit=50"]);

    const waiting = within(row("acme/waiting"));
    expect(waiting.getByText("GitHub Actions")).toBeInTheDocument();
    expect(waiting.getByText("Exported v3")).toBeInTheDocument();
    expect(waiting.getByText("No result yet")).toBeInTheDocument();
    expect(waiting.getByText("Waiting for the first run")).toBeInTheDocument();
    expect(waiting.getByRole("link", { name: "Export PR" })).toHaveAttribute(
      "href",
      "https://github.com/acme/waiting/pull/2",
    );

    const old = within(row("acme/old"));
    expect(old.getByText("Replaced by Perf")).toBeInTheDocument();
    expect(old.getByText("Last result v2")).toBeInTheDocument();
    expect(old.getByText("Update available")).toBeInTheDocument();
    expect(old.queryByText("Succeeded")).not.toBeInTheDocument();

    const live = within(row("acme/live"));
    expect(live.getByText("Failed")).toBeInTheDocument();
    expect(live.queryByText("Update available")).not.toBeInTheDocument();
    expect(live.queryByText("Waiting for the first run")).not.toBeInTheDocument();
    expect(screen.getByText("No CI runs yet")).toBeInTheDocument();
  });

  it("without installations offers to add one, and no update", async () => {
    renderTab();
    expect(await screen.findByText("No agent is exported yet")).toBeInTheDocument();
    expect(screen.getByText("Active in 0 repos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update CI config" })).not.toBeInTheDocument();

    for (const name of ["Add to CI", "Add repository"]) {
      fireEvent.click(button(name));
      expect(screen.getByRole("dialog", { name: "Export a1" })).toBeInTheDocument();
      expect(wizard.props).toEqual({});
      fireEvent.click(button("Close"));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    }
  });

  it("Update CI config of one installation opens the wizard with its settings", async () => {
    api.view = view([installation("api", { triggers: ["reopened"], post_as: "pr_comment" })]);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Update CI config" }));
    expect(wizard.props).toEqual({
      update: true,
      initial: { repo: "acme/api", triggers: ["reopened"], post_as: "pr_comment" },
    });
  });

  it("Update CI config of two installations chooses no repository and takes the newest settings", async () => {
    api.view = view([
      installation("new", { installed_at: "2026-12-25T10:00:00.000Z", post_as: "none" }),
      installation("older", { installed_at: "2026-12-01T10:00:00.000Z" }),
    ]);
    renderTab();
    fireEvent.click(await screen.findByRole("button", { name: "Update CI config" }));
    expect(wizard.props).toEqual({
      update: true,
      initial: { repo: null, triggers: ["opened", "synchronize"], post_as: "none" },
    });
  });

  it("shows the placeholder, then the first-load error with Retry", async () => {
    api.status = 500;
    renderTab();
    expect(await screen.findByText("Loading CI runs…")).toBeInTheDocument();
    expect(await screen.findByText("Couldn’t load CI runs")).toBeInTheDocument();
    expect(screen.queryByText(/Active in/)).not.toBeInTheDocument();
    api.status = 200;
    fireEvent.click(button("Retry"));
    expect(await screen.findByText("Active in 0 repos")).toBeInTheDocument();
  });

  it("saves Fail CI on at once, shows it while saving and reads the installations again", async () => {
    renderTab();
    await screen.findByText("Active in 0 repos");
    api.holdPut = true;
    fireEvent.change(failOn(), { target: { value: "warning" } });
    await waitFor(() => expect(api.puts).toEqual([{ ci_fail_on: "warning" }]));
    expect(failOn().value).toBe("warning");
    api.held[0]!();
    expect(await screen.findByText(/only after you update their CI config/)).toBeInTheDocument();
    expect(failOn().value).toBe("warning");
    await waitFor(() => expect(api.gets).toHaveLength(2));
  });

  it("brings the old Fail CI on back with the error when saving fails", async () => {
    api.putStatus = 403;
    renderTab();
    await screen.findByText("Active in 0 repos");
    fireEvent.change(failOn(), { target: { value: "any" } });
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn’t save: No rights");
    expect(failOn().value).toBe("critical");
    expect(screen.queryByText(/only after you update/)).not.toBeInTheDocument();
    // The error is shown here, so the global toast stays away.
    expect(api.failedMeta).toEqual([{ skipGlobalErrorToast: true }]);
  });

  it("sends quick changes one after another, and the last choice wins on screen and in the cache", async () => {
    const qc = renderTab();
    await screen.findByText("Active in 0 repos");
    api.holdPut = true;
    fireEvent.change(failOn(), { target: { value: "warning" } });
    await waitFor(() => expect(api.held).toHaveLength(1));
    fireEvent.change(failOn(), { target: { value: "any" } });
    await new Promise((r) => setTimeout(r, 30));
    expect(api.puts).toEqual([{ ci_fail_on: "warning" }]); // the second save waits
    expect(failOn().value).toBe("any");

    api.held[0]!();
    await waitFor(() => expect(api.puts).toEqual([{ ci_fail_on: "warning" }, { ci_fail_on: "any" }]));
    expect(failOn().value).toBe("any");
    api.held[1]!();
    expect(await screen.findByText(/only after you update their CI config/)).toBeInTheDocument();
    expect(failOn().value).toBe("any");
    expect(qc.getQueryData<Agent>(["agent", "a1"])?.ci_fail_on).toBe("any");
  });
});
