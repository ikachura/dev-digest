import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent, AgentRunEstimate } from "@devdigest/shared";
import prReview from "../../../messages/en/prReview.json";
import { MAX_AGENTS, RunAgentsButton, summarizeEstimates, useAgentChoice, type AgentLaunch } from ".";

afterEach(cleanup);

const agent = (id: string, enabled = true) => ({ id, name: id, enabled }) as Agent;

describe("useAgentChoice (SPEC-08 AC-3)", () => {
  const AGENTS = [agent("a"), agent("off", false), agent("b")];

  it("starts with the enabled agents; a disabled one can be added; Clear and Select all", () => {
    const { result, rerender } = renderHook(({ agents }) => useAgentChoice(agents), {
      initialProps: { agents: undefined as Agent[] | undefined },
    });
    expect(result.current.chosen).toEqual([]);
    rerender({ agents: AGENTS });
    expect(result.current.chosen).toEqual(["a", "b"]);
    expect(result.current.isChosen("off")).toBe(false);

    act(() => result.current.toggle("off"));
    act(() => result.current.toggle("a"));
    expect(result.current.chosen).toEqual(["off", "b"]);
    act(() => result.current.clear());
    expect(result.current.chosen).toEqual([]);
    act(() => result.current.selectAll());
    expect(result.current.chosen).toEqual(["a", "b"]);

    rerender({ agents: [agent("b")] });
    expect(result.current.chosen).toEqual(["b"]);
  });

  it("starts with the given ids, a disabled one too, without the unknown ones", () => {
    const { result } = renderHook(() => useAgentChoice(AGENTS, ["off", "deleted"]));
    expect(result.current.chosen).toEqual(["off"]);
  });
});

describe("summarizeEstimates (SPEC-08 AC-7)", () => {
  const estimate = (agent_id: string, ms: number | null, usd: number | null, cost_estimated = false): AgentRunEstimate => ({
    agent_id,
    avg_duration_ms: ms,
    avg_cost_usd: usd,
    cost_estimated,
  });
  const ESTIMATES = [
    estimate("a", 8000, 0.5),
    estimate("b", 9000, null),
    estimate("c", null, 0.25, true),
    estimate("not-chosen", 99_000, 9, true),
  ];

  it("takes the longest time and the sum of the known costs, and counts every gap", () => {
    expect(summarizeEstimates(["a", "b", "c", "never-run"], ESTIMATES)).toEqual({
      durationMs: 9000,
      costUsd: 0.75,
      estimated: true,
      missing: 3,
    });
    expect(summarizeEstimates(["a"], ESTIMATES)).toEqual({ durationMs: 8000, costUsd: 0.5, estimated: false, missing: 0 });
    expect(summarizeEstimates(["a"], [estimate("a", 0, 0)])).toMatchObject({ durationMs: 0, costUsd: 0, missing: 0 });
  });

  it("knows nothing without estimates", () => {
    const nothing = { durationMs: null, costUsd: null, estimated: false, missing: 2 };
    expect(summarizeEstimates(["a", "b"], undefined)).toEqual(nothing);
    expect(summarizeEstimates(["a", "b"], [])).toEqual(nothing);
  });
});

describe("RunAgentsButton (SPEC-08 AC-4)", () => {
  const ids = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`);
  const show = (prId: string | null, count: number, launch: Partial<AgentLaunch> = {}) => {
    cleanup();
    const props = { launch: vi.fn(), pending: false, error: null, clearError: vi.fn(), ...launch };
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <RunAgentsButton prId={prId} agentIds={ids(count)} launch={props} />
      </NextIntlClientProvider>,
    );
    return { button: screen.getByRole("button", { name: `Run multi-agent review (${count})` }), launch: props.launch };
  };

  it("is disabled without a PR or an agent, above the limit and while a launch is sent", () => {
    expect(show("p1", 0).button).toBeDisabled();
    expect(show(null, 2).button).toBeDisabled();
    expect(show("p1", 2, { pending: true }).button).toBeDisabled();
    const over = show("p1", MAX_AGENTS + 1).button;
    expect(over).toBeDisabled();
    expect(over).toHaveAccessibleDescription(/At most 10 agents/);

    const { button, launch } = show("p1", MAX_AGENTS);
    expect(screen.queryByText(/At most/)).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(launch).toHaveBeenCalledWith("p1", ids(MAX_AGENTS));
  });
});
