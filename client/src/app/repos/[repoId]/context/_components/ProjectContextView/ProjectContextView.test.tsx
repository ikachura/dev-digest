/* ProjectContextView — real QueryClient, repo context and hooks; only `fetch`,
   the route params and the app shell are mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ContextDocument, ProjectContextList } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/context.json";
import common from "../../../../../../../messages/en/common.json";
import { RepoProvider } from "../../../../../../lib/repo-context";
import { ToastProvider } from "../../../../../../lib/toast";
import { ProjectContextView } from "./ProjectContextView";

const route = vi.hoisted(() => ({ repoId: "r1" }));
vi.mock("next/navigation", () => ({
  usePathname: () => `/repos/${route.repoId}/context`,
  useParams: () => ({ repoId: route.repoId }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("../../../../../../components/app-shell", () => ({
  AppShell: ({ children, crumb }: { children: React.ReactNode; crumb: { label: string }[] }) => (
    <>
      <nav>{crumb.map((c) => c.label).join(" > ")}</nav>
      {children}
    </>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  route.repoId = "r1";
});

const doc = (path: string, extra: Partial<ContextDocument> = {}): ContextDocument => ({
  path,
  type: path.split("/").at(-2)!,
  size: 100,
  status: "ok",
  suspicious: false,
  ...extra,
});
const DOCS = [doc("docs/huge.md", { status: "too_large" }), doc("specs/api.md")];
const LIST: ProjectContextList = {
  repo_id: "r1",
  has_clone: true,
  version: { sha: "aaaaaaa1111", committed_at: "2026-12-20T10:00:00Z" },
  folders: ["specs", "rules"],
  documents: DOCS,
  total: 2,
  hidden: 0,
};

function setup({ list, down }: { list?: Partial<ProjectContextList>; down?: () => boolean } = {}) {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/repos")) return json([{ id: "r1", name: "app", full_name: "acme/app" }]);
      if (url.endsWith("/context")) {
        if (down?.()) return json({ error: { code: "boom", message: "DB down" } }, 500);
        return json({ ...LIST, ...list });
      }
      const path = decodeURIComponent(url.split("path=")[1]!);
      const big = path === "docs/huge.md";
      return json({
        ...DOCS.find((d) => d.path === path),
        content: big ? null : "# Public API\n\n![logo](https://example.com/logo.png)",
        injection_flags: [],
        used_by_agents: big ? 1 : 3,
      });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ context: messages, common }}>
        <ToastProvider>
          <RepoProvider>
            <ProjectContextView />
          </RepoProvider>
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("ProjectContextView", () => {
  it("opens the first document, even a too large one, and shows the one selected next", async () => {
    setup();
    expect(screen.getByRole("status", { name: "Loading documents…" })).toBeInTheDocument();
    expect(await screen.findByText("This file is too large to show (over 256 KB).")).toBeInTheDocument();
    expect(screen.getByText("Used by 1 agent")).toBeInTheDocument();
    expect(screen.getByRole("navigation")).toHaveTextContent("acme/app > Project Context");
    expect(screen.getByRole("button", { name: /huge\.md/ })).toHaveTextContent("too large");
    expect(screen.getByText("aaaaaaa")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /api\.md/ }));
    expect(await screen.findByRole("heading", { name: "Public API" })).toBeInTheDocument();
    expect(screen.getByText("Used by 3 agents")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /api\.md/ })).toHaveAttribute("aria-current", "true");
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("shows a load error and recovers with Retry", async () => {
    let down = true;
    setup({ down: () => down });
    expect(await screen.findByText("Couldn’t load documents")).toBeInTheDocument();
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: /api\.md/ })).toBeInTheDocument();
  });

  it("has its own state for no clone, no documents and an unknown repository", async () => {
    setup({ list: { has_clone: false, version: null, documents: [], total: 0 } });
    expect(await screen.findByText("No local clone")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    cleanup();

    setup({ list: { documents: [], total: 0 } });
    expect(await screen.findByText("No documents found")).toBeInTheDocument();
    expect(screen.getByText(/specs\/, rules\//)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh" })).toBeInTheDocument();
    cleanup();

    route.repoId = "nope";
    setup();
    expect(await screen.findByText("No repo selected")).toBeInTheDocument();
  });
});
