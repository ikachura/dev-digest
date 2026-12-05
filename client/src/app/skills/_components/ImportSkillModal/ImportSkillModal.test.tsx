/* ImportSkillModal — real QueryClient + hooks; only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { SkillImportPreview } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../lib/toast";
import { ImportSkillModal } from "./ImportSkillModal";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PREVIEW: SkillImportPreview = {
  name: "flaky-tests",
  description: "Flag sleeps and timing-dependent assertions in tests.",
  type: "rubric",
  body: "# Flaky tests\n\n- No `sleep()` in tests",
  source_file: "flaky-tests/SKILL.md",
  ignored_files: ["flaky-tests/scripts/check.sh", "flaky-tests/bin/tool"],
  warnings: ["Ignored extra markdown: flaky-tests/README.md"],
};

interface Call {
  method: string;
  url: string;
  body?: Record<string, unknown>;
}

function setup({ previewError, createError }: { previewError?: [number, string]; createError?: [number, string] } = {}) {
  const calls: Call[] = [];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      if (url.endsWith("/skills/import/preview")) {
        if (previewError)
          return json({ error: { code: previewError[1], message: `server says ${previewError[1]}` } }, previewError[0]);
        return json(PREVIEW);
      }
      if (method === "POST" && url.endsWith("/skills")) {
        if (createError) return json({ error: { code: createError[1], message: "nope" } }, createError[0]);
        return json({ ...body, id: "s9", enabled: true, version: 1 }, 201);
      }
      return json([]);
    }),
  );
  const onClose = vi.fn();
  const onSaved = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
        <ToastProvider>
          <ImportSkillModal onClose={onClose} onSaved={onSaved} />
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, onClose, onSaved };
}

const pick = (file: File) =>
  fireEvent.change(screen.getByLabelText("Skill file (.md or .zip)"), { target: { files: [file] } });
const zip = () => new File([new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3])], "flaky-tests.zip");
const saveBtn = () => screen.getByRole("button", { name: "Save skill" });

describe("ImportSkillModal", () => {
  it("previews a .zip (trust note, ignored files, rendered body, editable fields) and saves as imported", async () => {
    const { calls, onSaved } = setup();
    expect(saveBtn()).toBeDisabled();
    pick(zip());

    expect(await screen.findByText(/someone else's instructions inside your agent's prompt/)).toBeInTheDocument();
    const previewCall = calls.find((c) => c.url.endsWith("/skills/import/preview"))!;
    expect(previewCall.body).toEqual({ filename: "flaky-tests.zip", content_base64: "UEsDBAECAw==" });

    const ignored = screen.getByRole("list", { name: "2 files not imported, never executed" });
    expect(within(ignored).getAllByRole("listitem").map((li) => li.textContent)).toEqual(PREVIEW.ignored_files);
    expect(screen.getByText(PREVIEW.warnings[0]!)).toBeInTheDocument();
    expect(within(screen.getByTestId("import-body")).getByRole("heading", { name: "Flaky tests" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("flaky-tests");

    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "flaky-test-patterns" } });
    expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/skills"))).toBe(false); // nothing saved yet
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(calls.find((c) => c.method === "POST" && c.url.endsWith("/skills"))?.body).toEqual({
      name: "flaky-test-patterns",
      description: PREVIEW.description,
      type: "rubric",
      body: PREVIEW.body,
      source: "imported_url",
    });
  });

  it("Cancel after a preview saves nothing", async () => {
    const { calls, onClose, onSaved } = setup();
    pick(zip());
    await screen.findByText(/someone else's instructions/);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/skills"))).toEqual([]);
  });

  it("shows preview errors inline: mapped codes and the server message for others", async () => {
    setup({ previewError: [422, "no_skill_markdown"] });
    pick(zip());
    expect(await screen.findByRole("alert")).toHaveTextContent(/needs a SKILL.md/);
    cleanup();
    setup({ previewError: [422, "something_new"] });
    pick(zip());
    expect(await screen.findByRole("alert")).toHaveTextContent("server says something_new");
    expect(saveBtn()).toBeDisabled();
  });

  it("rejects files over 1 MB without uploading", () => {
    const { calls } = setup();
    pick(new File([new Uint8Array(1024 * 1024 + 1)], "huge.md"));
    expect(screen.getByRole("alert")).toHaveTextContent(/larger than 1 MB/);
    expect(calls).toEqual([]);
  });

  it("shows a 409 name clash on save next to the name", async () => {
    setup({ createError: [409, "skill_name_taken"] });
    pick(zip());
    await screen.findByText(/someone else's instructions/);
    fireEvent.click(saveBtn());
    expect(await screen.findByText("A skill with this name already exists in the workspace.")).toBeInTheDocument();
  });
});
