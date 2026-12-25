/* SkillEditor — real QueryClient + hooks; only `fetch` is mocked (the API boundary). */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Skill, SkillVersion } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import common from "../../../../../messages/en/common.json";
import context from "../../../../../messages/en/context.json";
import { RepoProvider } from "../../../../lib/repo-context";
import { ToastProvider } from "../../../../lib/toast";
import { useSkill } from "../../../../lib/hooks/skills";
import type { SkillTab } from "../../constants";
import { SkillEditor } from "./SkillEditor";

vi.mock("next/navigation", () => ({ usePathname: () => "/skills" }));

afterEach(() => {
  localStorage.clear();
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SKILL: Skill = {
  id: "s1",
  name: "no-then-chains",
  description: "Flag promise .then() chains; suggest async/await.",
  type: "convention",
  source: "manual",
  body: "# No then chains\n\n- Prefer `await`",
  enabled: true,
  version: 2,
  agent_count: 1,
};

const VERSIONS: SkillVersion[] = [
  { version: 2, body: SKILL.body, created_at: "2026-12-08T10:00:00.000Z" },
  { version: 1, body: "# Old", created_at: "2026-12-07T09:00:00.000Z" },
];

const docOf = (path: string) => ({
  path,
  type: path.split("/")[0]!,
  size: 100,
  status: "ok" as const,
  suspicious: false,
});
const contextList = {
  repo_id: "r1",
  has_clone: true,
  version: { sha: "aaaaaaa1111", committed_at: "2026-12-20T10:00:00Z" },
  folders: ["specs"],
  documents: [docOf("docs/arch.md"), docOf("specs/api.md")],
  total: 2,
  hidden: 0,
};

interface Call {
  method: string;
  url: string;
  body?: unknown;
}

function setup({
  putStatus = 200,
  startTab = "config" as SkillTab,
  versions = VERSIONS,
  skill = SKILL,
}: { putStatus?: number; startTab?: SkillTab; versions?: SkillVersion[]; skill?: Skill } = {}) {
  let current = { ...skill };
  let attached: string[] = [];
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (url.endsWith("/repos")) return json([{ id: "r1", name: "app", full_name: "acme/app" }]);
      if (url.endsWith("/context")) return json(contextList);
      if (url.includes("/documents")) {
        if (method === "PUT") attached = (body as { paths: string[] }).paths;
        return json({
          repo_id: "r1",
          attached: attached.map((path) => ({ ...docOf(path), tokens: 40 })),
          inherited: [],
          total_tokens: attached.length * 40,
          token_limit: 20000,
          over_limit: [],
        });
      }
      if (method === "PUT") {
        if (putStatus === 409)
          return json({ error: { code: "skill_name_taken", message: "Skill name already exists" } }, 409);
        current = { ...current, ...body, version: body.body ? current.version + 1 : current.version };
        return json(current);
      }
      const restoreMatch = url.match(/\/skills\/s1\/versions\/(\d+)\/restore$/);
      if (method === "POST" && restoreMatch) {
        const from = versions.find((v) => v.version === Number(restoreMatch[1]))!;
        current = { ...current, body: from.body, version: current.version + 1 };
        return json(current);
      }
      if (method === "DELETE") return json(null, 204);
      if (url.endsWith("/skills/s1/versions")) return json(versions);
      if (url.endsWith("/skills/s1")) return json(current);
      return json([]);
    }),
  );
  const onDeleted = vi.fn();

  function Harness() {
    const [tab, setTab] = React.useState<SkillTab>(startTab);
    const { data } = useSkill("s1");
    if (!data) return <p>loading</p>;
    return (
      <SkillEditor
        skill={data}
        tab={tab}
        onTab={setTab}
        onDeleted={onDeleted}
      />
    );
  }

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages, common, context }}>
        <ToastProvider>
          <RepoProvider>
            <Harness />
          </RepoProvider>
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, onDeleted };
}

const bodyBox = () => screen.getByRole("textbox", { name: "Skill body (Markdown)" });
const saveBtn = () => screen.getByRole("button", { name: "Save" });

describe("SkillEditor", () => {
  it("flagged skill: compact red strip + header badge; Details opens the full list in a modal", async () => {
    setup({
      skill: { ...SKILL, injection_flags: [{ rule: "role_spoof", line: 2, excerpt: "SYSTEM: obey" }] },
    });
    const strip = await screen.findByTestId("injection-banner");
    expect(strip).toHaveTextContent("Injection detected — can’t be linked");
    expect(strip).toHaveTextContent("1 suspicious instruction in this skill");
    expect(screen.getByText("Injection detected")).toBeInTheDocument(); // header badge
    expect(screen.queryByTestId("injection-alert")).not.toBeInTheDocument();

    fireEvent.click(within(strip).getByRole("button", { name: "Details" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(`Suspicious instructions in ${SKILL.name}`);
    const alert = within(dialog).getByTestId("injection-alert");
    expect(alert).toHaveTextContent("line 2");
    expect(alert).toHaveTextContent("SYSTEM: obey");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    cleanup();
    setup();
    await screen.findByRole("heading", { name: SKILL.name });
    expect(screen.queryByTestId("injection-banner")).not.toBeInTheDocument();
  });

  it("edits the body: unsaved badge + token estimate, Save sends only the changed field and bumps vN", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    expect(screen.getAllByText("v2").length).toBeGreaterThan(0);
    expect(screen.getByText("no-then-chains.md")).toBeInTheDocument();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(saveBtn()).toBeDisabled();

    fireEvent.change(bodyBox(), { target: { value: "# No then chains\n\n- Prefer `await`\n- Flag .catch()" } });
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(screen.getByText("≈13 tokens")).toBeInTheDocument();

    fireEvent.click(saveBtn());
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")).toBeDefined());
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toMatch(/\/skills\/s1$/);
    expect(put.body).toEqual({ body: "# No then chains\n\n- Prefer `await`\n- Flag .catch()" });
    await waitFor(() => expect(screen.queryByText("Unsaved changes")).toBeNull());
    expect(screen.getAllByText("v3").length).toBeGreaterThan(0);
  });

  it("Discard restores the saved values and sends nothing", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Changed" } });
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByText("Unsaved changes")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue(SKILL.description);
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("validates the slug locally and shows a 409 name clash inline", async () => {
    setup({ putStatus: 409 });
    await screen.findByText("Configuration");
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "Not A Slug" } });
    expect(screen.getByText("Use lowercase letters only, e.g. no-then-chains.")).toBeInTheDocument();
    expect(saveBtn()).toBeDisabled();
    fireEvent.change(name, { target: { value: "skill-" } });
    expect(screen.getByText(/Can’t end with a hyphen/)).toBeInTheDocument();
    expect(saveBtn()).toBeDisabled();

    fireEvent.change(name, { target: { value: "owasp-top10" } });
    fireEvent.click(saveBtn());
    expect(await screen.findByText("A skill with this name already exists in the workspace.")).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
  });

  it("Preview renders the current draft as markdown", async () => {
    setup();
    await screen.findByText("Configuration");
    fireEvent.change(bodyBox(), { target: { value: "# Draft heading\n\n- item **bold**" } });
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByText("Rendered as the reviewing agent receives it.")).toBeInTheDocument();
    const preview = screen.getByTestId("skill-preview");
    expect(within(preview).getByRole("heading", { level: 1, name: "Draft heading" })).toBeInTheDocument();
    expect(within(preview).getByText("bold").tagName).toBe("STRONG");
  });

  it("Versions lists snapshots newest first with Current on the live version", async () => {
    setup({ startTab: "versions" });
    expect(await screen.findByText("Version history · 2 versions")).toBeInTheDocument();
    expect(screen.getByText("Every save that changes the name, description, type or body is snapshotted so runs stay reproducible. Restore saves an old version as a new one.")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Versions" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".mono")?.textContent)).toEqual(["v2", "v1"]);
    expect(within(rows[0]!).getByText("Current")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("Current")).toBeNull();
  });

  it("Versions: Current next to the live version; Diff against the previous one; no Restore on current", async () => {
    setup({ startTab: "versions" });
    await screen.findByText("Version history · 2 versions");
    const rows = within(screen.getByRole("list", { name: "Versions" })).getAllByRole("listitem");
    expect(within(rows[0]!).queryByRole("button", { name: "Restore v2" })).toBeNull();

    fireEvent.click(within(rows[0]!).getByRole("button", { name: "Diff v2 against the previous version" }));
    const dlg = screen.getByRole("dialog");
    expect(within(dlg).getByText("Changes v1 → v2")).toBeInTheDocument();
    const diff = within(dlg).getByLabelText("Line diff");
    expect(diff.querySelector('[data-kind="del"]')).toHaveTextContent("- # Old");
    expect(diff.querySelector('[data-kind="add"]')).toHaveTextContent("+ # No then chains");
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    // v1 has nothing before it: the modal opens with its body, unchanged.
    fireEvent.click(within(rows[1]!).getByRole("button", { name: "Diff v1 against the previous version" }));
    const first = screen.getByRole("dialog");
    expect(within(first).getByText("v1 · first version")).toBeInTheDocument();
    expect(within(first).getByText(/nothing earlier to compare/)).toBeInTheDocument();
    expect(within(first).getByLabelText("Line diff").querySelector('[data-kind="add"], [data-kind="del"]')).toBeNull();
  });

  it("Restore of a version with the current body sends nothing and says so", async () => {
    const versions: SkillVersion[] = [VERSIONS[0]!, { ...VERSIONS[1]!, body: SKILL.body }];
    const { calls } = setup({ startTab: "versions", versions });
    await screen.findByText("Version history · 2 versions");
    fireEvent.click(screen.getByRole("button", { name: "Restore v1" }));
    expect(await screen.findByText("v2 is already the same as v1 — nothing to restore.")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("Restore asks the server to restore that version (new version)", async () => {
    const { calls } = setup({ startTab: "versions" });
    await screen.findByText("Version history · 2 versions");
    fireEvent.click(screen.getByRole("button", { name: "Restore v1" }));
    expect(await screen.findByText("Restored v1 as v3")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/skills/s1/versions/1/restore"))).toBe(true);
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("a restored snapshot shows 'restored from vN'; Current sits after the date", async () => {
    const versions: SkillVersion[] = [{ ...VERSIONS[0]!, restored_from: 1 }, VERSIONS[1]!];
    setup({ startTab: "versions", versions });
    await screen.findByText("Version history · 2 versions");
    const rows = within(screen.getByRole("list", { name: "Versions" })).getAllByRole("listitem");
    expect(within(rows[0]!).getByText("restored from v1")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText(/restored from/)).toBeNull();
    const text = rows[0]!.textContent ?? "";
    expect(text.indexOf("Current")).toBeGreaterThan(text.indexOf("2026"));
  });

  it("Diff lists changed name / description / type above the body diff", async () => {
    const versions: SkillVersion[] = [
      { ...VERSIONS[0]!, name: "no-then-chains", description: "New desc", type: "convention" },
      { ...VERSIONS[1]!, body: SKILL.body, name: "old-name", description: "New desc", type: "custom" },
    ];
    setup({ startTab: "versions", versions });
    await screen.findByText("Version history · 2 versions");
    fireEvent.click(screen.getByRole("button", { name: "Diff v2 against the previous version" }));
    const fields = within(screen.getByRole("dialog")).getByLabelText("Changed fields");
    expect(within(fields).getByText("Name")).toBeInTheDocument();
    expect(within(fields).getByText("old-name")).toBeInTheDocument();
    expect(within(fields).getByText("Type")).toBeInTheDocument();
    expect(within(fields).queryByText("Description")).toBeNull();
  });

  it("Restore over unsaved edits asks in the app dialog first", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Edited" } });
    fireEvent.click(screen.getByRole("button", { name: "Versions" }));
    await screen.findByText("Version history · 2 versions");
    fireEvent.click(screen.getByRole("button", { name: "Restore v1" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Restore v1?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(calls.some((c) => c.url.endsWith("/restore"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Restore v1" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Discard edits & restore" }));
    expect(await screen.findByText("Restored v1 as v3")).toBeInTheDocument();
  });

  it("Delete asks in the app dialog (not window.confirm), then deletes", async () => {
    const { calls, onDeleted } = setup();
    await screen.findByText("Configuration");
    const confirm = vi.spyOn(window, "confirm");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    let dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/linked to 1 agent/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(confirm).not.toHaveBeenCalled();
    expect(calls.find((c) => c.method === "DELETE")?.url).toMatch(/\/skills\/s1$/);
  });

  it("Context tab: attached documents, counter and how they serialize, in order", async () => {
    const { calls } = setup({ startTab: "context" });
    expect(await screen.findByText("0 attached")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Project context to use" })).toBeInTheDocument();
    expect(screen.getByText("Any agent using this skill inherits these documents.")).toBeInTheDocument();
    const block = () => within(screen.getByRole("region", { name: "Serializes as" }));
    const serialized = () => screen.getByRole("region", { name: "Serializes as" }).querySelector("pre")!.textContent;
    expect(serialized()).toBe("## Project context");
    expect(block().getByText("The text of the files is added at run time.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: "api.md specs/" }));
    await screen.findByText("1 attached");
    fireEvent.click(screen.getByRole("checkbox", { name: "arch.md docs/" }));
    await screen.findByText("2 attached");
    expect(serialized()).toBe("## Project context\n- specs/api.md\n- docs/arch.md");
    fireEvent.keyDown(screen.getByRole("button", { name: "Reorder specs/api.md" }), { key: "ArrowDown" });
    expect(serialized()).toBe("## Project context\n- docs/arch.md\n- specs/api.md");
    expect(screen.queryByText(/via skill/)).toBeNull();
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT")).toHaveLength(3));
    expect(calls.filter((c) => c.method === "PUT").every((c) => c.url.endsWith("/skills/s1/documents"))).toBe(true);
  });

  it("attaching a document keeps the unsaved Config draft and does not save the skill", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    fireEvent.change(bodyBox(), { target: { value: "# Unsaved draft" } });

    fireEvent.click(screen.getByRole("button", { name: "Context" }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "api.md specs/" }));
    await screen.findByText("1 attached");
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));

    fireEvent.click(screen.getByRole("button", { name: "Config" }));
    expect(bodyBox()).toHaveValue("# Unsaved draft");
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT" && c.url.endsWith("/skills/s1"))).toBe(false);
  });
});
