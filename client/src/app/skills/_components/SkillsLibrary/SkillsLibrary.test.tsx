/* SkillsLibrary — unsaved-changes guard. Real QueryClient + hooks + guard
   provider; `fetch` and the Next router (URL state) are mocked, AppShell is a
   pass-through (the shell's guarded links are covered in navigation-guard.test). */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import common from "../../../../../messages/en/common.json";
import { ToastProvider } from "../../../../lib/toast";
import { NavigationGuardProvider, useGuardedRouter } from "../../../../lib/navigation-guard";
import { SkillsLibrary } from "./SkillsLibrary";

// ---- URL state: a tiny store standing in for the App Router ----
const url = vi.hoisted(() => {
  let search = "";
  const subs = new Set<() => void>();
  const set = (href: string) => {
    search = href.includes("?") ? href.slice(href.indexOf("?") + 1) : "";
    subs.forEach((f) => f());
  };
  return {
    get: () => search,
    reset: (s = "") => (search = s),
    subscribe: (f: () => void) => (subs.add(f), () => subs.delete(f)),
    push: vi.fn(set),
    replace: vi.fn(set),
  };
});
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: url.push, replace: url.replace }),
  useSearchParams: () => new URLSearchParams(React.useSyncExternalStore(url.subscribe, url.get)),
  usePathname: () => "/skills",
}));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const mk = (id: string, name: string): Skill => ({
  id,
  name,
  description: `${name} description`,
  type: "convention",
  source: "manual",
  body: `# ${name}`,
  enabled: true,
  version: 1,
  agent_count: 0,
});
const A = mk("s1", "alpha-skill");
const B = mk("s2", "beta-skill");

beforeEach(() => {
  url.reset("skill=s1&tab=config");
  url.push.mockClear();
  url.replace.mockClear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Stands in for a sidebar link / g-shortcut: navigates through the guard. */
function ElsewhereButton() {
  const router = useGuardedRouter();
  return <button onClick={() => router.push("/agents")}>go-elsewhere</button>;
}

function setup() {
  const puts: unknown[] = [];
  let current = { ...A };
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (u: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "PUT") {
        const body = JSON.parse(String(init!.body));
        puts.push(body);
        current = { ...current, ...body };
        return json(current);
      }
      if (u.endsWith("/skills")) return json([current, B]);
      if (u.endsWith("/skills/s1")) return json(current);
      if (u.endsWith("/skills/s2")) return json(B);
      return json([]);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ skills: messages, common }}>
        <ToastProvider>
          <NavigationGuardProvider>
            <ElsewhereButton />
            <SkillsLibrary />
          </NavigationGuardProvider>
        </ToastProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return { puts };
}

const description = () => screen.getByRole("textbox", { name: "Description" });
const editDescription = async () => {
  await screen.findByText("Configuration");
  fireEvent.change(description(), { target: { value: "Edited" } });
};
const clickSkill = async (name: string) => fireEvent.click(await screen.findByText(name));
const dialog = () => screen.queryByRole("dialog");

describe("SkillsLibrary — unsaved changes guard", () => {
  it("switches skills without asking when nothing is edited", async () => {
    setup();
    await screen.findByText("Configuration");
    await clickSkill("beta-skill");
    expect(dialog()).not.toBeInTheDocument();
    expect(url.push).toHaveBeenCalledWith("/skills?skill=s2&tab=config");
  });

  it("moving between tabs keeps the draft and never asks", async () => {
    setup();
    await editDescription();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    fireEvent.click(screen.getByRole("button", { name: "Config" }));
    expect(dialog()).not.toBeInTheDocument();
    expect(description()).toHaveValue("Edited");
  });

  it("asks before switching skills; closing the dialog (×) stays with the draft", async () => {
    setup();
    await editDescription();
    await clickSkill("beta-skill");
    expect(dialog()).toBeInTheDocument();
    expect(url.push).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Keep editing" })).toBeNull();
    fireEvent.click(within(dialog()!).getByRole("button", { name: "Close" }));
    expect(dialog()).not.toBeInTheDocument();
    expect(description()).toHaveValue("Edited");
  });

  it("Discard & leave drops the edit and switches", async () => {
    const { puts } = setup();
    await editDescription();
    await clickSkill("beta-skill");
    fireEvent.click(screen.getByRole("button", { name: "Discard & leave" }));
    expect(url.push).toHaveBeenCalledWith("/skills?skill=s2&tab=config");
    expect(puts).toHaveLength(0);
  });

  it("Save & leave saves, then switches", async () => {
    const { puts } = setup();
    await editDescription();
    await clickSkill("beta-skill");
    fireEvent.click(screen.getByRole("button", { name: "Save & leave" }));
    await waitFor(() => expect(url.push).toHaveBeenCalledWith("/skills?skill=s2&tab=config"));
    expect(puts).toEqual([{ description: "Edited" }]);
  });

  it("guards app navigation (sidebar / shortcuts) too", async () => {
    setup();
    await editDescription();
    fireEvent.click(screen.getByRole("button", { name: "go-elsewhere" }));
    expect(dialog()).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Discard & leave" }));
    expect(url.push).toHaveBeenCalledWith("/agents");
  });

  it("an invalid draft can only be discarded", async () => {
    setup();
    await editDescription();
    fireEvent.change(description(), { target: { value: "" } });
    await clickSkill("beta-skill");
    expect(screen.getByRole("button", { name: "Save & leave" })).toBeDisabled();
    expect(screen.getByText(/fix them to save/)).toBeInTheDocument();
  });

  it("warns on tab close / reload only while dirty", async () => {
    setup();
    await screen.findByText("Configuration");
    const clean = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(clean);
    expect(clean.defaultPrevented).toBe(false);
    fireEvent.change(description(), { target: { value: "Edited" } });
    const dirty = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(dirty);
    expect(dirty.defaultPrevented).toBe(true);
  });
});
