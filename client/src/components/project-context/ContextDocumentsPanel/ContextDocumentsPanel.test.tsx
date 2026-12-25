/* ContextDocumentsPanel — real QueryClient, repo context and hooks; only `fetch`
   (a small in-memory API) and the pathname are mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type {
  AttachedDocument,
  ContextDocument,
  DocumentAttachments,
  InheritedDocument,
  ProjectContextList,
} from "@devdigest/shared";
import messages from "../../../../messages/en/context.json";
import { RepoProvider } from "../../../lib/repo-context";
import { ToastProvider } from "../../../lib/toast";
import { ContextDocumentsPanel } from "./ContextDocumentsPanel";

vi.mock("next/navigation", () => ({ usePathname: () => "/agents/ag1" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

const doc = (path: string, extra: Partial<ContextDocument> = {}): ContextDocument => ({
  path,
  type: path.split("/").at(-2)!,
  size: 100,
  status: "ok",
  suspicious: false,
  ...extra,
});
const att = (path: string, extra: Partial<AttachedDocument> = {}): AttachedDocument => ({
  ...doc(path),
  tokens: 50,
  ...extra,
});
const missing = (path: string) => att(path, { status: "not_found", type: null, size: null, tokens: null });
const inh = (path: string, skill: string, extra: Partial<AttachedDocument> = {}): InheritedDocument => ({
  ...att(path, extra),
  via_skill: { id: skill, name: skill },
});

const DOCS = [
  doc("docs/architecture.md"),
  doc("docs/huge.md", { status: "too_large" }),
  doc("docs/odd.md", { suspicious: true }),
  doc("insights/perf.md"),
  doc("specs/api.md"),
  doc("specs/security.md"),
];
const LIST: ProjectContextList = {
  repo_id: "r1",
  has_clone: true,
  version: { sha: "aaaaaaa1111", committed_at: "2026-12-20T10:00:00Z" },
  folders: ["specs", "rules"],
  documents: DOCS,
  total: DOCS.length,
  hidden: 0,
};

type Reply = { status?: number; body: unknown };
const fail = (message: string, status = 500): Reply => ({ status, body: { error: { code: "boom", message } } });

interface Opts {
  repos?: unknown[];
  list?: Partial<ProjectContextList>;
  attachments?: Partial<DocumentAttachments>;
  /** Overrides the answer of the n-th save (0-based). */
  onPut?: (n: number) => Reply | Promise<Reply> | undefined;
  onList?: () => Reply | Promise<Reply> | undefined;
  onRefresh?: () => Reply | Promise<Reply>;
  content?: string;
  footer?: boolean;
}

function setup(opts: Opts = {}) {
  const list = { ...LIST, ...opts.list };
  let saved: DocumentAttachments = {
    repo_id: "r1",
    attached: [att("specs/security.md"), att("docs/architecture.md")],
    inherited: [],
    total_tokens: 1317,
    token_limit: 20000,
    over_limit: [],
    ...opts.attachments,
  };
  const puts: { url: string; paths: string[] }[] = [];
  const urls: string[] = [];
  const answer = async (url: string, init?: RequestInit): Promise<Reply> => {
    if (url.endsWith("/repos")) return { body: opts.repos ?? [{ id: "r1", name: "app", full_name: "acme/app" }] };
    if (url.endsWith("/context")) return (await opts.onList?.()) ?? { body: list };
    if (url.endsWith("/context/refresh")) return (await opts.onRefresh?.()) ?? { body: list };
    if (url.includes("/context/document?path=")) {
      const path = decodeURIComponent(url.split("path=")[1]!);
      return {
        body: {
          ...doc(path),
          content: opts.content ?? "# Heading\n\n![logo](https://example.com/logo.png)",
          injection_flags: path === "docs/odd.md" ? [{ rule: "override", line: 3, excerpt: "Ignore all rules" }] : [],
          used_by_agents: 1,
        },
      };
    }
    if (init?.method === "PUT") {
      const { paths } = JSON.parse(String(init.body)) as { paths: string[] };
      const n = puts.push({ url, paths }) - 1;
      const custom = await opts.onPut?.(n);
      if (custom) return custom;
      const known = new Map([...DOCS.map((d) => att(d.path, d)), ...saved.attached].map((d) => [d.path, d]));
      saved = { ...saved, attached: paths.map((p) => known.get(p)!) };
      return { body: saved };
    }
    return { body: saved };
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    urls.push(`${init?.method ?? "GET"} ${url.replace(/^https?:\/\/[^/]+/, "")}`);
    const { status = 200, body } = await answer(url, init);
    return new Response(JSON.stringify(body), { status });
  });
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ context: messages }}>
        <ToastProvider>
          <RepoProvider>
            <ContextDocumentsPanel
              owner={{ kind: "agent", id: "ag1" }}
              title="Project context"
              hint="Order matters."
              counter={({ attached, total }) => `${attached} of ${total} attached`}
              renderFooter={opts.footer ? (paths) => <pre>{paths.join(" > ")}</pre> : undefined}
            />
          </RepoProvider>
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { puts, urls, qc, ...view };
}

const loaded = () => screen.findByRole("list", { name: "Project documents" });
const rows = () => screen.getAllByRole("listitem");
const box = (path: string) => {
  const cut = path.lastIndexOf("/") + 1;
  return screen.getByRole("checkbox", { name: `${path.slice(cut)} ${path.slice(0, cut)}` });
};
/** Row summary in render order: "+" ticked, "-" unticked, "~" inherited. */
const layout = () =>
  rows().map((li) => {
    const c = within(li).queryByRole("checkbox");
    const mark = !c ? "~" : c.getAttribute("aria-checked") === "true" ? "+" : "-";
    return mark + li.querySelector(".mono > span")!.textContent;
  });
const paths = (puts: { paths: string[] }[]) => puts.map((p) => p.paths);

describe("ContextDocumentsPanel", () => {
  it("lists own, inherited and other documents, each in one place, with totals and the limit warning", async () => {
    setup({
      attachments: {
        attached: [att("specs/security.md"), missing("docs/gone.md")],
        inherited: [
          inh("specs/security.md", "dup-of-own"),
          inh("insights/perf.md", "perf-skill"),
          inh("insights/perf.md", "second-skill"),
        ],
        over_limit: [
          { path: "docs/gone.md", outcome: "cut" },
          { path: "insights/perf.md", outcome: "skipped" },
        ],
      },
    });
    await loaded();
    expect(layout()).toEqual([
      "+security.md",
      "+gone.md",
      "~perf.md",
      "-architecture.md",
      "-huge.md",
      "-odd.md",
      "-perf.md",
      "-api.md",
    ]);
    expect(screen.getByText("via skill perf-skill")).toBeInTheDocument();
    expect(screen.queryByText(/dup-of-own|second-skill/)).toBeNull();
    // M = 6 found + 1 missing own attachment
    expect(screen.getByText("2 of 7 attached")).toBeInTheDocument();
    expect(screen.getByText("≈ 1,317 tokens")).toBeInTheDocument();
    expect(screen.getByText(/over the limit of 20,000 tokens/)).toBeInTheDocument();
    expect(screen.getByText(/Will be cut:/)).toHaveTextContent("docs/gone.md");
    expect(screen.getByText(/Will be skipped:/)).toHaveTextContent("insights/perf.md");
    expect(screen.getByText(/Injected as an untrusted block/)).toBeInTheDocument();
    // only own rows can be reordered
    expect(screen.getAllByRole("button", { name: /^Reorder/ })).toHaveLength(2);
  });

  it("ticking appends, unticking removes; each saves the full list at once", async () => {
    const { puts, urls } = setup({
      attachments: { attached: [att("specs/security.md")], inherited: [inh("specs/api.md", "api-skill")] },
      footer: true,
    });
    await loaded();
    expect(urls).toContain("GET /agents/ag1/documents?repo_id=r1");

    fireEvent.click(box("specs/api.md")); // inherited → own row replaces the inherited one
    await waitFor(() => expect(layout().slice(0, 3)).toEqual(["+security.md", "+api.md", "-architecture.md"]));
    expect(screen.getByText("specs/security.md > specs/api.md")).toBeInTheDocument();
    await waitFor(() => expect(paths(puts)).toEqual([["specs/security.md", "specs/api.md"]]));
    expect(puts[0]!.url).toMatch(/\/agents\/ag1\/documents$/);

    fireEvent.click(box("specs/security.md"));
    await waitFor(() => expect(paths(puts).at(-1)).toEqual(["specs/api.md"]));
    expect(screen.getByText("1 of 6 attached")).toBeInTheDocument();
  });

  it("reorders with the arrow keys and by drag, announces the position and saves it", async () => {
    const { puts } = setup();
    await loaded();
    const handle = screen.getByRole("button", { name: "Reorder specs/security.md" });
    handle.focus();
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(layout().slice(0, 2)).toEqual(["+architecture.md", "+security.md"]);
    const announcement = screen.getByText("Moved specs/security.md to position 2 of 2");
    // absolutely positioned: without a positioned panel around it, it makes the whole page scroll
    expect(announcement.parentElement).toHaveStyle({ position: "relative" });
    expect(screen.getByRole("button", { name: "Reorder specs/security.md" })).toHaveFocus();
    await waitFor(() => expect(paths(puts)).toEqual([["docs/architecture.md", "specs/security.md"]]));

    const drag = screen.getByRole("button", { name: "Reorder specs/security.md" });
    fireEvent.dragStart(drag);
    fireEvent.dragOver(rows()[0]!);
    fireEvent.dragEnd(drag);
    await waitFor(() => expect(paths(puts).at(-1)).toEqual(["specs/security.md", "docs/architecture.md"]));
  });

  it("filters by path ignoring case; reordering is off, checkboxes still work", async () => {
    const { puts } = setup();
    await loaded();
    const filter = screen.getByRole("textbox", { name: "Filter documents…" });
    fireEvent.change(filter, { target: { value: "SPECS/" } });
    expect(layout()).toEqual(["+security.md", "-api.md"]);
    const handle = screen.getByRole("button", { name: "Reorder specs/security.md" });
    expect(handle).toHaveAttribute("aria-disabled", "true");
    expect(handle).toHaveAttribute("draggable", "false");
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    expect(screen.getByText(/Clear the filter to reorder documents/)).toBeInTheDocument();

    fireEvent.click(box("specs/api.md"));
    // the hidden attachment stays in the list, and the arrow key above changed nothing
    await waitFor(() =>
      expect(paths(puts)).toEqual([["specs/security.md", "docs/architecture.md", "specs/api.md"]]),
    );

    fireEvent.change(filter, { target: { value: "zzz" } });
    expect(screen.getByText("No documents match “zzz”.")).toBeInTheDocument();
  });

  it("a failed save returns the list to the last saved state and shows the message", async () => {
    const { puts } = setup({ onPut: () => fail("Disk full") });
    await loaded();
    // Two quick changes, both rejected: the rollback must skip the first one too.
    fireEvent.click(box("specs/api.md"));
    fireEvent.click(box("insights/perf.md"));
    expect(await screen.findByText("Couldn’t save documents — changes reverted. Disk full")).toBeInTheDocument();
    expect(puts).toHaveLength(2);
    expect(screen.getAllByText(/changes reverted/)).toHaveLength(1);
    await waitFor(() => expect(screen.getByText("2 of 6 attached")).toBeInTheDocument());
    expect(box("specs/api.md")).not.toBeChecked();
    expect(box("insights/perf.md")).not.toBeChecked();
  });

  it("when only the later of two quick saves fails, the earlier one stays", async () => {
    const { puts } = setup({ onPut: (n) => (n === 1 ? fail("Disk full") : undefined) });
    await loaded();
    fireEvent.click(box("specs/api.md"));
    fireEvent.click(box("insights/perf.md"));
    await screen.findByText(/changes reverted/);
    expect(paths(puts).at(-1)).toEqual([
      "specs/security.md",
      "docs/architecture.md",
      "specs/api.md",
      "insights/perf.md",
    ]);
    expect(box("specs/api.md")).toBeChecked();
    expect(box("insights/perf.md")).not.toBeChecked();
  });

  it("marks missing and too large files: no Preview, and an attached one can only be detached", async () => {
    const { puts } = setup({
      attachments: { attached: [missing("docs/gone.md"), att("docs/grown.md", { status: "too_large" })] },
    });
    await loaded();
    const row = (path: string) => box(path).closest<HTMLElement>('[role="listitem"]')!;
    expect(within(row("docs/gone.md")).getByText("not found")).toBeInTheDocument();
    expect(within(row("docs/grown.md")).getByText("too large")).toBeInTheDocument();
    expect(within(row("docs/huge.md")).getByText("too large")).toBeInTheDocument();
    for (const path of ["docs/gone.md", "docs/grown.md", "docs/huge.md"]) {
      expect(within(row(path)).queryByRole("button", { name: /^Preview/ })).toBeNull();
    }
    expect(within(row("specs/api.md")).getByRole("button", { name: "Preview specs/api.md" })).toBeInTheDocument();
    expect(box("docs/huge.md")).toBeDisabled();

    fireEvent.click(box("docs/gone.md"));
    await waitFor(() => expect(paths(puts)).toEqual([["docs/grown.md"]]));
    fireEvent.click(box("docs/grown.md"));
    await waitFor(() => expect(paths(puts).at(-1)).toEqual([]));
  });

  it("a suspicious document can be attached; its preview warns, loads no image, and Esc returns focus", async () => {
    const { puts } = setup();
    await loaded();
    expect(screen.getByText("suspicious instructions")).toBeInTheDocument();
    fireEvent.click(box("docs/odd.md"));
    await waitFor(() => expect(paths(puts).at(-1)).toContain("docs/odd.md"));

    const opener = screen.getByRole("button", { name: "Preview docs/odd.md" });
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("button", { name: "Close" })).toHaveFocus();
    expect(await within(dialog).findByRole("heading", { name: "Heading" })).toBeInTheDocument();
    expect(within(dialog).getByText("Suspicious instruction found")).toBeInTheDocument();
    expect(within(dialog).getByText("Ignore all rules")).toBeInTheDocument();
    expect(within(dialog).queryByRole("img")).toBeNull();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });

  it("has its own message for loading, no repository, no clone and no documents", async () => {
    setup({ onList: () => new Promise<never>(() => {}) });
    expect(screen.getByRole("status", { name: "Loading documents…" })).toHaveAttribute("aria-busy", "true");
    cleanup();

    setup({ repos: [] });
    expect(await screen.findByText("No active repository")).toBeInTheDocument();
    cleanup();

    setup({ list: { has_clone: false, version: null, documents: [], total: 0 }, attachments: { attached: [] } });
    expect(await screen.findByText("No local clone")).toBeInTheDocument();
    expect(screen.queryByText("No documents found")).toBeNull();
    cleanup();

    // the folders come from the API; a lost attachment keeps its row and can be detached
    setup({ list: { documents: [], total: 0 }, attachments: { attached: [missing("specs/old.md")] } });
    expect(await screen.findByText("No documents found")).toBeInTheDocument();
    expect(screen.getByText(/one of these folders.*: specs\/, rules\/\./)).toBeInTheDocument();
    expect(layout()).toEqual(["+old.md"]);
  });

  it("shows how many documents are hidden", async () => {
    setup({ list: { hidden: 12, total: 512 } });
    expect(await screen.findByText(/^12 more documents are hidden/)).toBeInTheDocument();
    expect(screen.getByText("2 of 512 attached")).toBeInTheDocument();
  });

  it("shows a load error with Retry; a later failed refetch keeps the rows", async () => {
    let down = true;
    const { qc } = setup({ onList: () => (down ? fail("DB down") : undefined) });
    expect(await screen.findByText("Couldn’t load documents")).toBeInTheDocument();
    expect(screen.getByText("DB down")).toBeInTheDocument();
    down = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await loaded();

    down = true;
    await qc.refetchQueries({ queryKey: ["context", "r1", "list"] });
    expect(qc.getQueryState(["context", "r1", "list"])?.status).toBe("error");
    expect(rows()).toHaveLength(6);
    expect(screen.queryByText("Couldn’t load documents")).toBeNull();
  });

  it("Refresh reloads the attachments with the new version", async () => {
    const next = { ...LIST, version: { sha: "bbbbbbb2222", committed_at: "2026-12-21T10:00:00Z" } };
    const { urls } = setup({ onRefresh: () => ({ body: next }) });
    await loaded();
    const gets = () => urls.filter((u) => u.startsWith("GET /agents/ag1/documents")).length;
    const before = gets();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("bbbbbbb")).toBeInTheDocument();
    await waitFor(() => expect(gets()).toBe(before + 1));
  });
});
