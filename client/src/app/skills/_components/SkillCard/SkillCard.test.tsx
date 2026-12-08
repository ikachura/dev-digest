import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

const SKILL: Skill = {
  id: "s1",
  name: "owasp-top10",
  description: "Flag injection, secrets and missing auth checks in changed handlers.",
  type: "security",
  source: "imported_url",
  body: "# OWASP",
  enabled: true,
  version: 3,
  agent_count: 2,
};

function renderCard(props: Partial<React.ComponentProps<typeof SkillCard>> = {}) {
  const onSelect = vi.fn();
  const onToggle = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillCard skill={SKILL} onSelect={onSelect} onToggle={onToggle} {...props} />
    </NextIntlClientProvider>,
  );
  return { onSelect, onToggle };
}

describe("SkillCard", () => {
  it("shows name, description, type, source, version and agent count; toggle and select are separate", () => {
    const { onSelect, onToggle } = renderCard();
    expect(screen.getByRole("button", { name: "owasp-top10" })).toBeInTheDocument();
    expect(screen.getByText(SKILL.description)).toBeInTheDocument();
    expect(screen.getByText("security")).toBeInTheDocument();
    expect(screen.getByText("Imported")).toBeInTheDocument();
    expect(screen.getByText("v3")).toHaveAttribute("title", "Current version: 3");
    expect(screen.getByText("2 agents")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Enable owasp-top10" }));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "owasp-top10" }));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("reads 'No agents' when the skill is not linked", () => {
    renderCard({ skill: { ...SKILL, agent_count: 0, source: "manual" } });
    expect(screen.getByText("No agents")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
  });
});
