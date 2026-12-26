/* ExportWizard over the real hooks and a mocked API (SPEC-09 AC-1 to AC-10, AC-13 to
   AC-18, AC-41). */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, CiExportPreview, CiExportResult } from "@devdigest/shared";
import ciExport from "../../../../../../../../../../messages/en/ciExport.json";
import { ExportWizard, type ExportWizardProps } from "./ExportWizard";

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "",
  provider: "openrouter",
  model: "m",
  system_prompt: "p",
  enabled: true,
  version: 3,
  strategy: "auto",
  ci_fail_on: "critical",
  repo_intel: true,
};
const MANIFEST = ".devdigest/agents/security-reviewer.yaml";
const MEMORY = ".devdigest/memory.jsonl";
const WORKFLOW = ".github/workflows/devdigest-review.yml";
const RUNNER = ".devdigest/runner/index.mjs";
const BUILD = "cd agent-runner && npm run build";

/** What the API answers; a test changes it before or between the steps. */
const api = {
  version: 1,
  replaces: null as string | null,
  runner: { path: RUNNER, size: 1_600_000 } as CiExportPreview["runner"],
  secret: "not_set" as string | null,
  export: { status: 200, body: {} as unknown },
  hold: null as Promise<void> | null,
  previews: [] as URLSearchParams[],
  exports: [] as unknown[],
};

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const refuse = (status: number, code: string, message: string) => {
  api.export = { status, body: { error: { code, message } } };
};
const succeed = (over: Partial<CiExportResult>) => {
  api.export = { status: 200, body: { status: "pr", pr_url: null, zip: null, ...over } };
};

beforeEach(() => {
  Object.assign(api, {
    version: 1,
    replaces: null,
    runner: { path: RUNNER, size: 1_600_000 },
    secret: "not_set",
    hold: null,
    previews: [],
    exports: [],
  });
  succeed({ pr_url: "https://github.com/acme/api/pull/7" });
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const { pathname, searchParams } = new URL(input);
    if (pathname === "/repos") return answer([{ full_name: "acme/api" }, { full_name: "acme/web" }]);
    if (pathname === "/agents/ag1/ci-secret")
      return api.secret ? answer({ status: api.secret }) : answer({ error: { code: "x", message: "no" } }, 404);
    if (pathname === "/agents/ag1/ci-export") {
      api.previews.push(searchParams);
      const triggers = searchParams.get("triggers");
      return answer({
        files: [
          { path: MANIFEST, contents: `version: ${api.version}`, editable: false },
          { path: MEMORY, contents: "", editable: false },
          { path: WORKFLOW, contents: `types: [${triggers}]`, editable: true },
        ],
        runner: api.runner,
        build_command: BUILD,
        // Unlike the server's, different for each request: shows which one is sent back.
        fingerprint: `v${api.version} ${triggers}`,
        replaces: searchParams.get("repo") === "acme/web" ? api.replaces : null,
      } satisfies CiExportPreview);
    }
    if (pathname === "/agents/ag1/export-ci") {
      api.exports.push(JSON.parse(String(init?.body)));
      await api.hold;
      return answer(api.export.body, api.export.status);
    }
    throw new Error(`Unexpected request: ${pathname}`);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Page({ onClose, ...props }: Partial<ExportWizardProps>) {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Add to CI</button>
      {open && (
        <ExportWizard
          agent={AGENT}
          {...props}
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function open(props: Partial<ExportWizardProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ ciExport }}>
        <Page {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  const opener = screen.getByRole("button", { name: "Add to CI" });
  opener.focus();
  fireEvent.click(opener);
  return { qc, opener };
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const click = (name: string | RegExp) => fireEvent.click(button(name));
const picker = () => screen.findByRole("combobox", { name: /Target repository/ });
const pick = async (repo: string) => fireEvent.change(await picker(), { target: { value: repo } });
const editor = () => screen.findByRole("textbox", { name: WORKFLOW });
const heading = (name: RegExp) => screen.findByRole("heading", { name });
async function next() {
  await waitFor(() => expect(button("Continue")).toBeEnabled());
  click("Continue");
}
async function toPreview(repo = "acme/api") {
  await pick(repo);
  await next();
  await editor();
}
async function toInstall(edit?: string) {
  await toPreview();
  if (edit) fireEvent.change(await editor(), { target: { value: edit } });
  await next();
  await next();
  await waitFor(() => expect(button("Install")).toBeEnabled());
}

describe("ExportWizard: choosing", () => {
  it("opens at Target with GitHub Actions and the imported repositories, and warns about a replaced agent", async () => {
    api.replaces = "Old Reviewer";
    open();
    expect(screen.getByRole("dialog", { name: "Export to CI" })).toHaveTextContent(
      "Run Security Reviewer automatically on pull requests",
    );
    expect(screen.getByRole("group", { name: "GitHub Actions" })).toBeVisible();
    expect(screen.queryByText(/CircleCI|Jenkins|Generic CLI/)).not.toBeInTheDocument();
    const options = within(await picker()).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Choose a repository", "acme/api", "acme/web"]);
    expect(button("Continue")).toBeDisabled();

    await pick("acme/web");
    expect(await screen.findByText(/was of the agent “Old Reviewer”/)).toBeVisible();
    await pick("acme/api");
    await waitFor(() => expect(button("Continue")).toBeEnabled());
    expect(screen.queryByText(/Old Reviewer/)).not.toBeInTheDocument();
  });

  it("does not go past Target for a provider other than OpenRouter", async () => {
    open({ agent: { ...AGENT, provider: "openai" } });
    await pick("acme/api");
    expect(screen.getByText(/CI supports only OpenRouter/)).toBeVisible();
    expect(button("Continue")).toBeDisabled();
    expect(api.previews).toHaveLength(0);
  });

  it("previews every file, and only the workflow can be edited", async () => {
    open();
    await toPreview();
    const list = screen.getByRole("list", { name: "Files to create" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      MANIFEST,
      MEMORY,
      WORKFLOW,
      `${RUNNER} · 1,563 KB`,
    ]);
    expect(within(list).queryByRole("button", { name: RUNNER })).not.toBeInTheDocument();
    expect(await editor()).toHaveValue("types: [opened,synchronize]");
    expect(screen.getByText(/Not exported: project documents, repo-intel context, PR intent and memory/)).toBeVisible();
    expect(screen.queryByText(/manual edits/)).not.toBeInTheDocument();
    expect(screen.getByText(/a changed base branch must be reviewed again/)).toBeVisible();

    click(MANIFEST);
    expect(screen.getByRole("region", { name: MANIFEST })).toHaveTextContent("version: 1");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    click(MEMORY);
    expect(screen.getByText("This file is empty.")).toBeVisible();

    click(WORKFLOW);
    fireEvent.change(await editor(), { target: { value: "x".repeat(64 * 1024 + 1) } });
    expect(screen.getByRole("alert")).toHaveTextContent("larger than 64 KB");
    expect(button("Continue")).toBeDisabled();
  });

  it("offers triggers and ways of posting, and shows the state of the secrets", async () => {
    open();
    await toPreview();
    await next();
    const pressed = () =>
      ["opened", "synchronize", "reopened"].map((x) => button(`pull_request:${x}`).getAttribute("aria-pressed"));
    expect(pressed()).toEqual(["true", "true", "false"]);
    expect(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).checked)).toEqual([true, false, false]);
    const secrets = within(screen.getByRole("list", { name: "Secrets expected" })).getAllByRole("listitem");
    await waitFor(() => expect(secrets[0]).toHaveTextContent(/^OPENROUTER_API_KEY.*not set$/));
    expect(secrets[1]).toHaveTextContent(/^GITHUB_TOKEN.*ready$/);
    expect(screen.getByText("Fail CI on").parentElement).toHaveTextContent(/then make the check required in/);

    click("pull_request:opened");
    click("pull_request:synchronize");
    expect(button("Continue")).toBeDisabled();
    expect(screen.getByText("Select at least one trigger.")).toBeVisible();
    // Not a choice: an edit of the PR always starts a review.
    expect(screen.getByText(/a changed base branch must be reviewed again/)).toBeVisible();
    click("pull_request:reopened");
    fireEvent.click(screen.getByRole("radio", { name: "PR comment" }));
    await next();
    await waitFor(() => expect(button("Install")).toBeEnabled());
    click("Install");
    await heading(/Export finished/);
    // The fingerprint is the one of the files on screen, not of a later read.
    expect(api.exports).toEqual([
      {
        repo: "acme/api",
        action: "open_pr",
        post_as: "pr_comment",
        triggers: ["reopened"],
        fingerprint: "v1 opened,synchronize",
        workflow: null,
      },
    ]);
  });

  it.each([
    ["ready", /ready$/],
    [null, /can't check$/],
  ])("a secret status %s does not block the export", async (secret, text) => {
    api.secret = secret;
    open();
    await toPreview();
    await next();
    const row = screen.getByText("OPENROUTER_API_KEY").closest("li");
    await waitFor(() => expect(row).toHaveTextContent(text));
    expect(button("Continue")).toBeEnabled();
  });

  it("locks the settings while the workflow is edited, until Reset to generated", async () => {
    open();
    await toPreview();
    fireEvent.change(await editor(), { target: { value: "name: mine" } });
    await next();
    expect(screen.getByText(/The workflow was edited by hand/)).toBeVisible();
    for (const control of [button("pull_request:opened"), ...screen.getAllByRole("radio")]) expect(control).toBeDisabled();

    click("Reset to generated");
    expect(button("pull_request:opened")).toBeEnabled();
    expect(screen.queryByText(/The workflow was edited by hand/)).not.toBeInTheDocument();
    await next();
    await waitFor(() => expect(button("Install")).toBeEnabled());
    click("Install");
    await heading(/Export finished/);
    expect(api.exports).toEqual([expect.objectContaining({ workflow: null })]);
  });

  it("an update starts with the saved settings and says that manual edits are lost", async () => {
    open({ update: true, initial: { repo: "acme/web", triggers: ["reopened"], post_as: "none" } });
    expect(await picker()).toHaveValue("acme/web");
    await next();
    await editor();
    expect(screen.getByText(/Earlier manual edits of the workflow in the repository are not carried over/)).toBeVisible();
    await next();
    expect(button("pull_request:reopened")).toHaveAttribute("aria-pressed", "true");
    expect(button("pull_request:opened")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("radio", { name: "None (exit code only)" })).toBeChecked();
  });
});

describe("ExportWizard: installing", () => {
  it.each([
    ["github_rights", "Resource not accessible", /Contents, Pull requests and Workflows \(write\) and Actions \(read\)/],
    ["github_error", "<b>GitHub is down</b>", /<b>GitHub is down<\/b>/],
  ])("%s keeps every choice, and Retry sends the same request", async (code, message, shown) => {
    refuse(502, code, message);
    open();
    await toInstall("name: mine");
    expect(button(/Open a PR/)).toHaveTextContent("acme/api titled “Add DevDigest CI review” with the 4 generated files");
    expect(screen.getByRole("link", { name: "GitHub Action setup docs" })).toHaveAttribute(
      "href",
      "https://github.com/ikachura/dev-digest/blob/main/docs/export-to-ci.md",
    );
    click(/Copy files as a zip/);
    click("Install");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveTextContent(shown);
    expect(button(/Copy files as a zip/)).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(api.exports).toHaveLength(2));
    expect(api.exports[1]).toEqual(api.exports[0]);
    expect(api.exports[0]).toEqual({
      repo: "acme/api",
      action: "files",
      post_as: "github_review",
      triggers: ["opened", "synchronize"],
      fingerprint: "v1 opened,synchronize",
      workflow: "name: mine",
    });
  });

  it("an outdated preview leads to the new one, and the export sends the new fingerprint", async () => {
    refuse(409, "ci_preview_outdated", "changed");
    open();
    await toInstall("name: mine");
    click("Install");
    expect(await screen.findByRole("alert")).toHaveTextContent(/changed after the preview was made/);
    api.version = 2;
    succeed({ pr_url: "https://github.com/acme/api/pull/7" });
    click("Open the new preview");

    expect(await editor()).toHaveValue("name: mine");
    click(MANIFEST);
    expect(screen.getByRole("region", { name: MANIFEST })).toHaveTextContent("version: 2");
    await next();
    await next();
    click("Install");
    await heading(/Export finished/);
    expect(api.exports[1]).toMatchObject({ fingerprint: "v2 opened,synchronize", workflow: "name: mine" });
  });

  it("a refused workflow shows the reason and leads back to its text", async () => {
    refuse(422, "ci_workflow_invalid", "The workflow uses pull_request_target");
    open();
    await toInstall("on: pull_request_target");
    click("Install");
    expect(await screen.findByRole("alert")).toHaveTextContent("The workflow uses pull_request_target");
    click("Edit the workflow");
    expect(await editor()).toHaveValue("on: pull_request_target");
  });

  it("without a built runner Install is disabled and shows the command; Check again reads the files again", async () => {
    api.runner = null;
    open();
    await toPreview();
    await next();
    await next();
    expect(await screen.findByText(BUILD)).toBeVisible();
    expect(button("Install")).toBeDisabled();

    api.runner = { path: RUNNER, size: 10 };
    click("Check again");
    await editor();
    await next();
    await next();
    await waitFor(() => expect(button("Install")).toBeEnabled());
    expect(screen.queryByText(BUILD)).not.toBeInTheDocument();
  });

  it("ends with the PR link, the reminder of the secret, and fresh CI runs", async () => {
    let release = () => {};
    api.hold = new Promise((resolve) => (release = resolve));
    const { qc } = open();
    qc.setQueryData(["ci-runs", "ag1", 50], {});
    await toInstall();
    click("Install");
    expect(await screen.findByRole("button", { name: "Installing…" })).toBeDisabled();
    expect(button("Back")).toBeDisabled();
    // An export that cannot be stopped is not hidden either.
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await act(async () => release());
    expect(await screen.findByRole("link", { name: "Open the pull request" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/pull/7",
    );
    expect(screen.getByText("OPENROUTER_API_KEY")).toBeVisible();
    await waitFor(() => expect(qc.getQueryState(["ci-runs", "ag1", 50])?.isInvalidated).toBe(true));
  });

  it("a PR address outside GitHub is not a link", async () => {
    succeed({ pr_url: "javascript:alert(1)" });
    open();
    await toInstall();
    click("Install");
    expect(await screen.findByText("javascript:alert(1)")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("downloads exactly the bytes of the zip", async () => {
    const bytes = [0x50, 0x4b, 0, 255, 128, 10];
    succeed({ status: "zip", zip: { name: "devdigest-ci.zip", base64: btoa(String.fromCharCode(...bytes)) } });
    const blobs: Blob[] = [];
    // A subclass, so the real URL stays as it is for the next tests.
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override createObjectURL = (b: Blob) => (blobs.push(b), "blob:zip");
        static override revokeObjectURL = () => {};
      },
    );
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(`${this.href} ${this.download}`);
    });
    open();
    await toInstall();
    click(/Copy files as a zip/);
    click("Install");
    expect(await screen.findByText(/The zip was downloaded/)).toBeVisible();
    expect(screen.getByText("OPENROUTER_API_KEY")).toBeVisible();
    expect(names).toEqual(["blob:zip devdigest-ci.zip"]);
    const read = await new Promise<ArrayBuffer>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.readAsArrayBuffer(blobs[0]!);
    });
    expect([...new Uint8Array(read)]).toEqual(bytes);
  });

  it("says that the open export PR is up to date, and links to it", async () => {
    succeed({ status: "up_to_date", pr_url: "https://github.com/acme/api/pull/7" });
    open();
    await toInstall();
    click("Install");
    expect(await screen.findByText(/open pull request in acme\/api is up to date/)).toBeVisible();
    expect(screen.queryByText(/default branch/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the pull request" })).toHaveAttribute(
      "href",
      "https://github.com/acme/api/pull/7",
    );
  });

  it("says that the repository is up to date, without a PR", async () => {
    succeed({ status: "up_to_date" });
    open();
    await toInstall();
    click("Install");
    expect(await screen.findByText(/acme\/api is up to date/)).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("OPENROUTER_API_KEY")).toBeVisible();
  });
});

describe("ExportWizard: keyboard", () => {
  // fireEvent returns false when the handler took the key; else the browser moves the focus.
  const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey });

  it("keeps Tab inside, focuses the heading of each step, and Esc gives the focus back", async () => {
    const onClose = vi.fn();
    const { opener } = open({ onClose });
    expect(await heading(/Step 1 of 4: Target/)).toHaveFocus();
    await pick("acme/api");
    await waitFor(() => expect(button("Continue")).toBeEnabled());

    button("Continue").focus();
    expect(tab()).toBe(false);
    expect(button("Close")).toHaveFocus();
    expect(tab(true)).toBe(false);
    expect(button("Continue")).toHaveFocus();
    expect(tab(true)).toBe(true);
    // Focus that was lost outside comes back too.
    opener.focus();
    tab();
    expect(button("Close")).toHaveFocus();

    await next();
    expect(await heading(/Step 2 of 4: Preview/)).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("does not react while another dialog is on top", async () => {
    const onClose = vi.fn();
    open({ onClose });
    const top = document.createElement("div");
    top.setAttribute("role", "dialog");
    document.body.append(top);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(tab()).toBe(true);
    top.remove();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
