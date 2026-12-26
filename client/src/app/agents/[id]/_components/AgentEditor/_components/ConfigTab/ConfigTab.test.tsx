/* ConfigTab delete — the Delete button asks in the app's ConfirmDialog; Cancel /
   Esc delete nothing; confirm deletes, toasts and calls onDeleted. Real
   QueryClient + hooks, `fetch` mocked. */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/agents.json";
import common from "../../../../../../../../messages/en/common.json";
import { ToastProvider } from "../../../../../../../lib/toast";
import { ConfigTab } from "./ConfigTab";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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

function setup() {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (init?.method === "PUT") bodies.push(JSON.parse(String(init.body)));
      const body = url.endsWith("/models") ? [] : { ok: true };
      return new Response(JSON.stringify(body), { status: 200 });
    }),
  );
  const confirmSpy = vi.spyOn(window, "confirm");
  const onDeleted = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ agents: messages, common }}>
        <ToastProvider>
          <ConfigTab agent={AGENT} onDeleted={onDeleted} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, bodies, confirmSpy, onDeleted };
}
const deleteBtn = () => screen.getByRole("button", { name: "Delete" });
const deletes = (calls: string[]) => calls.filter((c) => c.startsWith("DELETE"));

describe("ConfigTab delete", () => {
  it("asks in the app dialog; Cancel and Esc delete nothing", () => {
    const { calls, confirmSpy, onDeleted } = setup();
    fireEvent.click(deleteBtn());
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Delete agent?")).toBeInTheDocument();
    expect(within(dialog).getByText("Security Reviewer")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(deleteBtn());
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(deletes(calls)).toEqual([]);
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("confirm deletes the agent, toasts and calls onDeleted", async () => {
    const { calls, onDeleted } = setup();
    fireEvent.click(deleteBtn());
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete agent" }));
    await waitFor(() => expect(deletes(calls)).toEqual(["DELETE http://localhost:3001/agents/ag1"]));
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await screen.findByText("Agent “Security Reviewer” deleted")).toBeInTheDocument();
  });
});

describe("ConfigTab save", () => {
  it("has no CI gate and does not send ci_fail_on, so an old form cannot write it back", async () => {
    const { bodies } = setup();
    expect(screen.queryByText("CI gate")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save agent" }));
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toHaveProperty("name", "Security Reviewer");
    expect(bodies[0]).not.toHaveProperty("ci_fail_on");
  });
});
