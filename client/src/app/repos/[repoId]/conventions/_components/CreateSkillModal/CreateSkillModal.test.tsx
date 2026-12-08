/* CreateSkillModal — real QueryClient + hooks; only `fetch` is mocked. */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import conventions from "../../../../../../../messages/en/conventions.json";
import skills from "../../../../../../../messages/en/skills.json";
import { CreateSkillModal } from "./CreateSkillModal";
import { buildSkillBody, fenceLang } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const conv = (id: string, rule: string, path: string): ConventionCandidate => ({
  id,
  rule,
  evidence_path: path,
  evidence_snippet: `// ${id}`,
  evidence_start_line: 1,
  evidence_end_line: 1,
  confidence: 0.9,
  accepted: true,
  status: "accepted",
});
const ACCEPTED = [
  conv("11111111-1111-4111-8111-111111111111", "Use async/await", "src/a.ts"),
  conv("22222222-2222-4222-8222-222222222222", "Redis goes through the singleton", "src/lib/redis.ts"),
];

function setup(createError?: [number, string]) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      calls.push({ url, body });
      if (createError)
        return new Response(JSON.stringify({ error: { code: createError[1], message: "name already taken" } }), {
          status: createError[0],
        });
      return new Response(JSON.stringify({ ...body, id: "s1", type: "convention", source: "extracted" }), { status: 201 });
    }),
  );
  const onClose = vi.fn();
  const onCreated = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ conventions, skills }}>
        <CreateSkillModal
          repoId="r1"
          repoFullName="acme/payments-api"
          accepted={ACCEPTED}
          onClose={onClose}
          onCreated={onCreated}
        />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { calls, onClose, onCreated };
}

const bodyBox = () => screen.getByRole("textbox", { name: "Skill body (Markdown)" }) as HTMLTextAreaElement;

describe("CreateSkillModal", () => {
  it("prefills name, description and a body with every accepted convention", () => {
    setup();
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("repo-conventions");
    expect((screen.getByRole("textbox", { name: "Description" }) as HTMLInputElement).value).toContain("acme/payments-api");
    expect(bodyBox().value).toContain("1. **Use async/await**");
    expect(bodyBox().value).toContain("2. **Redis goes through the singleton**");
  });

  it("unchecking a convention removes it from the body and the request", async () => {
    const { calls, onCreated } = setup();
    fireEvent.click(screen.getByRole("checkbox", { name: "Redis goes through the singleton" }));
    expect(bodyBox().value).not.toContain("Redis");
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(calls[0]!.url).toMatch(/\/repos\/r1\/conventions\/skill$/);
    expect(calls[0]!.body).toMatchObject({ name: "repo-conventions", convention_ids: [ACCEPTED[0]!.id] });
    expect(String(calls[0]!.body.body)).not.toContain("Redis");
  });

  it("keeps a hand-edited body until 'Regenerate from selection'", () => {
    setup();
    fireEvent.change(bodyBox(), { target: { value: "# Custom" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Use async/await" }));
    expect(bodyBox().value).toBe("# Custom");
    fireEvent.click(screen.getByRole("button", { name: "Regenerate from selection" }));
    expect(bodyBox().value).toContain("Redis");
    expect(bodyBox().value).not.toContain("Use async/await");
  });

  it("disables save with nothing selected or an invalid name", () => {
    setup();
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "Bad Name" } });
    expect(screen.getByRole("alert")).toHaveTextContent(/kebab-case/);
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
  });

  it("shows a taken name inline", async () => {
    setup([409, "skill_name_taken"]);
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("name already taken");
  });

  it("Cancel closes without a request", () => {
    const { calls, onClose } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalled();
    expect(calls).toHaveLength(0);
  });
});

describe("buildSkillBody", () => {
  it("numbers rules with evidence and a fenced snippet", () => {
    const body = buildSkillBody([ACCEPTED[0]!], { title: "T", intro: "I", rules: "Rules", evidence: "Evidence" });
    expect(body).toContain("# T\n\nI\n\n## Rules");
    expect(body).toContain("Evidence: `src/a.ts:1`");
    expect(body).toContain("```ts\n   // 11111111");
  });
  it("maps extensions to fence languages", () => {
    expect(fenceLang("a/b.tsx")).toBe("tsx");
    expect(fenceLang("Makefile")).toBe("");
  });
});
