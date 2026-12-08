import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { SkillsListView } from "./SkillsListView";

afterEach(cleanup);

const sk = (id: string, name: string, description = ""): Skill => ({
  id,
  name,
  description,
  type: "custom",
  source: "manual",
  body: "b",
  enabled: true,
  version: 1,
  agent_count: 0,
});

type Props = React.ComponentProps<typeof SkillsListView>;

function renderList(props: Partial<Props> = {}) {
  const handlers = { onRetry: vi.fn(), onSelect: vi.fn(), onToggle: vi.fn(), onCreate: vi.fn(), onImport: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillsListView skills={[]} isLoading={false} error={null} selectedId={null} {...handlers} {...props} />
    </NextIntlClientProvider>,
  );
  return handlers;
}

describe("SkillsListView", () => {
  it("filters cards by search and opens Create / Import from the Add Skill menu", () => {
    const h = renderList({ skills: [sk("a", "no-then-chains", "async style"), sk("b", "owasp-top10", "security")] });
    const list = screen.getByRole("list", { name: "Skills" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);

    fireEvent.change(screen.getByRole("textbox", { name: "Search skills…" }), { target: { value: "async" } });
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(screen.getByRole("textbox", { name: "Search skills…" }), { target: { value: "zzz" } });
    expect(screen.getByText("No skills match “zzz”.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Add Skill/ }));
    fireEvent.click(screen.getByRole("button", { name: "Create" }));
    expect(h.onCreate).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Add Skill/ }));
    fireEvent.click(screen.getByRole("button", { name: "Import file" }));
    expect(h.onImport).toHaveBeenCalled();
  });

  it("shows loading skeletons, then an error with retry", () => {
    renderList({ skills: undefined, isLoading: true });
    expect(screen.getByLabelText("Loading skills…")).toHaveAttribute("aria-busy", "true");
    cleanup();
    const h = renderList({ skills: undefined, error: new Error("DB down") });
    expect(screen.getByText("Couldn’t load skills")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(h.onRetry).toHaveBeenCalled();
  });
});
