/* SkillEditor — real QueryClient + hooks; only `fetch` is mocked (the API boundary). */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Skill, SkillVersion } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../lib/toast";
import { useSkill } from "../../../../lib/hooks/skills";
import type { SkillTab } from "../../constants";
import { SkillEditor } from "./SkillEditor";

afterEach(() => {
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

interface Call {
  method: string;
  url: string;
  body?: unknown;
}

function setup({ putStatus = 200, startTab = "config" as SkillTab, isNew = false } = {}) {
  let current = { ...SKILL };
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) =>
    status === 204 ? new Response(null, { status }) : new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (method === "PUT") {
        if (putStatus === 409)
          return json({ error: { code: "skill_name_taken", message: "Skill name already exists" } }, 409);
        current = { ...current, ...body, version: body.body ? current.version + 1 : current.version };
        return json(current);
      }
      if (method === "POST" && url.endsWith("/skills")) return json({ ...SKILL, ...body, id: "s9", version: 1 }, 201);
      if (method === "DELETE") return json(null, 204);
      if (url.endsWith("/skills/s1/versions")) return json(VERSIONS);
      if (url.endsWith("/skills/s1")) return json(current);
      return json([]);
    }),
  );
  const onCreated = vi.fn();
  const onDeleted = vi.fn();
  const onCancelNew = vi.fn();

  function Harness() {
    const [tab, setTab] = React.useState<SkillTab>(startTab);
    const { data } = useSkill(isNew ? null : "s1");
    if (!isNew && !data) return <p>loading</p>;
    return (
      <SkillEditor
        skill={isNew ? null : data!}
        tab={tab}
        onTab={setTab}
        onCreated={onCreated}
        onDeleted={onDeleted}
        onCancelNew={onCancelNew}
      />
    );
  }

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>
          <Harness />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, onCreated, onDeleted, onCancelNew };
}

const bodyBox = () => screen.getByRole("textbox", { name: "Skill body (Markdown)" });
const saveBtn = () => screen.getByRole("button", { name: "Save" });

describe("SkillEditor", () => {
  it("edits the body: unsaved badge + token estimate, Save sends only the changed field and bumps vN", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    expect(screen.getAllByText("v2").length).toBeGreaterThan(0);
    expect(screen.getByText("no-then-chains.md")).toBeInTheDocument();
    expect(screen.queryByText("unsaved")).toBeNull();
    expect(saveBtn()).toBeDisabled();

    fireEvent.change(bodyBox(), { target: { value: "# No then chains\n\n- Prefer `await`\n- Flag .catch()" } });
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    expect(screen.getByText("≈13 tokens")).toBeInTheDocument();

    fireEvent.click(saveBtn());
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")).toBeDefined());
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url).toMatch(/\/skills\/s1$/);
    expect(put.body).toEqual({ body: "# No then chains\n\n- Prefer `await`\n- Flag .catch()" });
    await waitFor(() => expect(screen.queryByText("unsaved")).toBeNull());
    expect(screen.getAllByText("v3").length).toBeGreaterThan(0);
  });

  it("Discard restores the saved values and sends nothing", async () => {
    const { calls } = setup();
    await screen.findByText("Configuration");
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Changed" } });
    expect(screen.getByText("unsaved")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(screen.queryByText("unsaved")).toBeNull();
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue(SKILL.description);
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("validates the slug locally and shows a 409 name clash inline", async () => {
    setup({ putStatus: 409 });
    await screen.findByText("Configuration");
    const name = screen.getByRole("textbox", { name: "Name" });
    fireEvent.change(name, { target: { value: "Not A Slug" } });
    expect(screen.getByText(/Use lowercase kebab-case/)).toBeInTheDocument();
    expect(saveBtn()).toBeDisabled();

    fireEvent.change(name, { target: { value: "owasp-top10" } });
    fireEvent.click(saveBtn());
    expect(await screen.findByText("A skill with this name already exists in the workspace.")).toBeInTheDocument();
    expect(screen.getByText("unsaved")).toBeInTheDocument();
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
    expect(screen.getByText("Every save of the body snapshots it so runs stay reproducible.")).toBeInTheDocument();
    const rows = within(screen.getByRole("list", { name: "Versions" })).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".mono")?.textContent)).toEqual(["v2", "v1"]);
    expect(within(rows[0]!).getByText("Current")).toBeInTheDocument();
    expect(within(rows[1]!).queryByText("Current")).toBeNull();
  });

  it("Delete asks for confirmation, then deletes", async () => {
    const { calls, onDeleted } = setup();
    await screen.findByText("Configuration");
    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(confirm.mock.calls[0]![0]).toMatch(/linked to 1 agent/);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(calls.find((c) => c.method === "DELETE")?.url).toMatch(/\/skills\/s1$/);
  });

  it("create mode: no Versions tab; Create posts a manual skill", async () => {
    const { calls, onCreated } = setup({ isNew: true });
    expect(screen.getByRole("heading", { name: "New skill", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Versions" })).toBeNull();
    const create = screen.getByRole("button", { name: "Create skill" });
    expect(create).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "flaky-tests" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Description" }), { target: { value: "Flag sleeps in tests." } });
    fireEvent.change(bodyBox(), { target: { value: "# Flaky tests" } });
    fireEvent.click(create);
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({
      name: "flaky-tests",
      description: "Flag sleeps in tests.",
      type: "custom",
      body: "# Flaky tests",
      enabled: true,
      source: "manual",
    });
  });
});
