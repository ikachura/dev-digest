/* The value components of the agent statistics: runs, costs, accept rate, status, donut. */
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import agentMetrics from "../../../messages/en/agentMetrics.json";
import { AcceptRate, CostNote, CostParts, CostValue, DonutList, RunsCount, RunsLine, RunStatusLabel, StatCard } from ".";
import { toSegments } from "./DonutList/helpers";

afterEach(cleanup);

/** Renders and returns the visible text; one component per call. */
function textOf(ui: React.ReactElement): string {
  cleanup();
  const { container } = render(
    <NextIntlClientProvider locale="en" messages={{ agentMetrics }}>
      {ui}
    </NextIntlClientProvider>,
  );
  return container.textContent!;
}

const rate = (accepted: number, decisions: number) =>
  textOf(
    <AcceptRate metrics={{ accepted, decisions, accept_rate: decisions ? accepted / decisions : null }} />,
  );

describe("agent metrics", () => {
  it("RunsCount names failed runs only when there are some (AC-8)", () => {
    expect(textOf(<RunsCount metrics={{ runs: 12, failed_runs: 0 }} />)).toBe("12");
    expect(textOf(<RunsCount metrics={{ runs: 12, failed_runs: 2 }} />)).toBe("12 2 failed");
  });

  it("AcceptRate shows its counts and marks 1 to 4 decisions (AC-11, AC-12)", () => {
    expect(rate(7, 9)).toBe("78% · 7 of 9");
    expect(rate(5, 5)).toBe("100% · 5 of 5");
    expect(rate(2, 4)).toBe("50% · 2 of 4small sample");
    expect(rate(0, 1)).toBe("0% · 0 of 1small sample");
    expect(rate(0, 0)).toBe("— no decisions");
  });

  it("CostValue: ~ only for estimates, a free model is not unknown (AC-9, AC-13)", () => {
    expect(textOf(<CostValue value={0.0123} estimated={false} />)).toBe("$0.0123");
    expect(textOf(<CostValue value={0.0123} estimated />)).toBe("~$0.0123");
    expect(textOf(<CostValue value={0} estimated={false} />)).toBe("$0.0000");
    expect(textOf(<CostValue value={null} estimated />)).toBe("—");
  });

  it("CostParts shows the three parts; CostNote says what they mean and describes the card (AC-14)", () => {
    textOf(
      <>
        <StatCard label="Total cost" value="$1.52" describedBy="note">
          <CostParts metrics={{ billed_cost_usd: 1.5, estimated_cost_usd: 0.02, runs_without_cost: 3 }} />
        </StatCard>
        <CostNote id="note" />
      </>,
    );
    const values = () => screen.getAllByRole("definition").map((d) => d.textContent);
    expect(screen.getAllByRole("term").map((d) => d.textContent)).toEqual([
      "Billed",
      "Estimated",
      "Runs without a known cost",
    ]);
    expect(values()).toEqual(["$1.50", "~$0.0200", "3"]);
    expect(screen.getByRole("group", { name: "Total cost" })).toHaveAccessibleDescription(
      /not in the total.*made by DevDigest.*not checked against an invoice.*Only review runs/,
    );
    textOf(<CostParts metrics={{ billed_cost_usd: 0, estimated_cost_usd: null, runs_without_cost: 0 }} />);
    expect(values()).toEqual(["$0.0000", "—", "0"]);
  });

  it("RunsLine has the runs of every interval as text; StatCard groups its content by label", () => {
    const interval = (day: number, runs: number) => ({
      start: new Date(2026, 11, day).toISOString(),
      end: new Date(2026, 11, day + 1).toISOString(),
      runs,
      critical: 0,
      warning: 0,
      suggestion: 0,
    });
    textOf(
      <StatCard label="Total runs" value="1">
        <RunsLine intervals={[interval(1, 0), interval(2, 1)]} />
      </StatCard>,
    );
    const card = screen.getByRole("group", { name: "Total runs" });
    const items = within(card).getAllByRole("listitem").map((li) => li.textContent);
    expect(items[0]).toMatch(/^Dec 1, 2026.*: 0 runs$/);
    expect(items[1]).toMatch(/^Dec 2, 2026.*: 1 run$/);
  });

  it("RunStatusLabel says the status in words", () => {
    expect((["done", "failed", "cancelled"] as const).map((x) => textOf(<RunStatusLabel status={x} />))).toEqual([
      "Done",
      "Failed",
      "Cancelled",
    ]);
  });

  it("DonutList lists every item; one without a value is — and has no segment (AC-26)", () => {
    const items = [
      { key: "a", label: "<b>Security</b>", value: 0.5, display: "$0.5000" },
      { key: "b", label: "Unknown model", value: null, display: "never shown" },
      { key: "c", label: "Style", value: 0.25, display: "$0.2500" },
    ];
    textOf(<DonutList label="Cost by agent" items={items} />);
    const list = screen.getByRole("list", { name: "Cost by agent" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "<b>Security</b>$0.5000",
      "Unknown model—",
      "Style$0.2500",
    ]);
    const segments = toSegments(items);
    expect(segments.map((x) => [x.label, x.value])).toEqual([
      ["<b>Security</b>", 0.5],
      ["Style", 0.25],
    ]);
    expect(document.querySelectorAll(".recharts-pie-sector")).toHaveLength(2);
  });
});
