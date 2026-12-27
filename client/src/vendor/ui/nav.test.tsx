import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NAV, SHORTCUTS } from "./nav";
import { Sidebar } from "./shell";
import shell from "../../../messages/en/shell.json";

afterEach(cleanup);

describe("sidebar nav", () => {
  it("has a SKILLS LAB section with Skills (g s) and Agents; Pull Requests, Onboarding Tour and Project Context are under WORKSPACE", () => {
    expect(NAV.map((g) => [g.section, g.items.map((i) => i.key)])).toEqual([
      ["WORKSPACE", ["pulls", "onboarding-tour", "context"]],
      ["SKILLS LAB", ["skills", "agents", "conventions", "eval"]],
      ["GLOBAL", ["multi-agent", "agent-performance", "ci-runs"]],
    ]);
    expect(NAV[0]!.items[1]).toMatchObject({ label: "Onboarding Tour", href: "/repos/:repoId/onboarding" }); // SPEC-02 AC-1
    expect(NAV[0]!.items[2]).toMatchObject({ label: "Project Context", href: "/repos/:repoId/context", icon: "Folder" });
    expect(NAV[1]!.items[0]).toMatchObject({ href: "/skills", icon: "Sparkles", gKey: "s" });
    expect(SHORTCUTS.some((s) => s.keys === "g s" && s.label === "Go to Skills")).toBe(true);
  });

  it("renders the Skills link in the sidebar", () => {
    render(<Sidebar ctx={{ activeKey: "skills", repos: [] }} />);
    const section = screen.getByText("SKILLS LAB").parentElement!;
    expect(within(section).getByRole("link", { name: /Skills/ })).toHaveAttribute("href", "/skills");
    expect(within(section).getByRole("link", { name: /Agents/ })).toHaveAttribute("href", "/agents");
  });

  it("SPEC-06 AC-1: Agent Performance under GLOBAL, named as in the command palette", () => {
    render(<Sidebar ctx={{ activeKey: "agent-performance", repos: [] }} />);
    const section = screen.getByText("GLOBAL").parentElement!;
    expect(within(section).getByRole("link", { name: shell.nav["agent-performance"] })).toHaveAttribute(
      "href",
      "/agent-performance",
    );
  });

  it("SPEC-11 AC-46: Eval Dashboard under SKILLS LAB, named as in the command palette", () => {
    render(<Sidebar ctx={{ activeKey: "eval", repos: [] }} />);
    const section = screen.getByText("SKILLS LAB").parentElement!;
    expect(within(section).getByRole("link", { name: shell.nav.eval })).toHaveAttribute("href", "/eval");
  });

  it("SPEC-08 AC-14: Multi-Agent Review under GLOBAL, named as in the command palette", () => {
    expect(NAV[2]!.items[0]).toMatchObject({
      key: "multi-agent",
      label: shell.nav["multi-agent"],
      href: "/repos/:repoId/multi-agent",
      icon: "Users",
    });
  });

  it("SPEC-09 AC-38: CI Runs under GLOBAL, named as in the command palette", () => {
    expect(NAV[2]!.items[2]).toMatchObject({ key: "ci-runs", label: shell.nav["ci-runs"], href: "/ci-runs" });
  });
});
