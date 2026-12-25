import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ProjectContextList } from "@devdigest/shared";
import messages from "../../../../messages/en/context.json";
import { useProjectContext } from "../../../lib/hooks/project-context";
import { ToastProvider } from "../../../lib/toast";
import { ContextVersionBar } from "./ContextVersionBar";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const list = (sha: string): ProjectContextList => ({
  repo_id: "r1",
  has_clone: true,
  version: { sha, committed_at: "2026-12-20T10:00:00Z" },
  folders: ["specs"],
  documents: [],
  total: 0,
  hidden: 0,
});

/** Two bars of one repo, as on a page and in a tab. */
function Bars() {
  const { data } = useProjectContext("r1");
  if (!data) return null;
  return (
    <>
      <ContextVersionBar repoId="r1" version={data.version} />
      <ContextVersionBar repoId="r1" version={data.version} />
    </>
  );
}

function setup() {
  let finish: (res: Response) => void = () => {};
  const posted = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Promise.resolve(new Response(JSON.stringify(list("aaaaaaa1111"))));
      posted(url);
      return new Promise<Response>((resolve) => (finish = resolve));
    }),
  );
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <NextIntlClientProvider locale="en" messages={{ context: messages }}>
        <ToastProvider>
          <Bars />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { posted, finish: (body: unknown, status = 200) => finish(new Response(JSON.stringify(body), { status })) };
}

describe("ContextVersionBar", () => {
  it("shows the version; Refresh disables every bar with progress, then shows the new SHA", async () => {
    const { posted, finish } = setup();
    expect(await screen.findAllByText("aaaaaaa")).toHaveLength(2);
    expect(screen.getAllByText(/Dec 20, 2026/)).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Refresh" })[0]!);
    const busy = await screen.findAllByRole("button", { name: "Refreshing…" });
    expect(busy).toHaveLength(2);
    busy.forEach((b) => expect(b).toBeDisabled());
    expect(posted).toHaveBeenCalledWith(expect.stringMatching(/\/repos\/r1\/context\/refresh$/));

    finish(list("bbbbbbb2222"));
    expect(await screen.findAllByText("bbbbbbb")).toHaveLength(2);
    (await screen.findAllByRole("button", { name: "Refresh" })).forEach((b) => expect(b).toBeEnabled());
  });

  it("a failed refresh keeps the old version and shows the message", async () => {
    const { finish } = setup();
    fireEvent.click((await screen.findAllByRole("button", { name: "Refresh" }))[0]!);
    await screen.findAllByRole("button", { name: "Refreshing…" });
    finish({ error: { code: "context_refresh_failed", message: "No route to GitHub" } }, 502);
    expect(await screen.findByText("Couldn’t refresh documents. No route to GitHub")).toBeInTheDocument();
    expect(screen.getAllByText("aaaaaaa")).toHaveLength(2);
    expect(await screen.findAllByRole("button", { name: "Refresh" })).toHaveLength(2);
  });
});
