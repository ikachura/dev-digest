/* The trend chart: gaps, breaks and the tooltip (SPEC-11 AC-57 to AC-59). */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TestApp, day, point } from "../test-fixtures";
import { TrendChart } from ".";
import { yOf } from "./geometry";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Number of runs in each connected part of a metric's line. */
const parts = (container: HTMLElement, metric: string) =>
  [...container.querySelectorAll(`[data-metric="${metric}"] path`)].map((p) => Number(p.getAttribute("data-runs")));

describe("TrendChart", () => {
  it("leaves a gap for a missing value and draws no line across a break", () => {
    const points = [
      point({ run_id: "r1", ran_at: day(1) }),
      point({ run_id: "r2", ran_at: day(2), recall: null }),
      point({ run_id: "r3", ran_at: day(3), recall: 0 }),
      point({ run_id: "r4", ran_at: day(4), dataset_version: 4, break_before: "dataset" }),
      point({ run_id: "r5", ran_at: day(5), dataset_version: 4, break_before: "scoring" }),
    ];
    const { container } = render(<TrendChart points={points} />, { wrapper: TestApp });
    expect(parts(container, "precision")).toEqual([3, 1, 1]);
    expect(parts(container, "recall")).toEqual([1, 1, 1, 1]);
    expect(container.querySelectorAll("[data-break]")).toHaveLength(2);
    expect(
      within(screen.getByRole("list", { name: "Points that cannot be compared" }))
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "A. Before Dec 4, 2026, 12:00 PM: different case sets (v3 → v4). The points before and after this mark cannot be compared.",
      "B. Before Dec 5, 2026, 12:00 PM: different scoring rules. The points before and after this mark cannot be compared.",
    ]);
    // Oldest first, and 100% above 0%.
    expect(screen.getAllByRole("img").map((p) => p.getAttribute("aria-label")!.slice(0, 6))).toEqual(
      ["Dec 1,", "Dec 2,", "Dec 3,", "Dec 4,", "Dec 5,"],
    );
    expect(yOf(1)).toBeLessThan(yOf(0));
    expect(screen.getByText("0%")).toBeInTheDocument();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("opens the same tooltip by focus and by hover; Escape, blur and leaving close it", () => {
    render(<TrendChart points={[point(), point({ run_id: "r2", ran_at: day(2), recall: null })]} />, {
      wrapper: TestApp,
    });
    const [first, second] = screen.getAllByRole("img");
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    // In the tab order of the page.
    expect(first).toHaveAttribute("tabindex", "0");
    act(() => first!.focus());
    const text = screen.getByRole("tooltip").textContent;
    expect(text).toBe(
      "Dec 1, 2026, 12:00 PMRecall 80.0%Precision 70.0%Grounding pass rate 100.0%Model deepseek/deepseek-chat" +
        "Prompt version v6Dataset version v3Cost ~$0.0123Trials per case 3",
    );
    expect(first).toHaveAccessibleDescription(/Model deepseek\/deepseek-chat/);
    fireEvent.keyDown(first!, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    act(() => second!.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent("Recall —");
    act(() => second!.blur());
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();

    fireEvent.mouseEnter(first!);
    expect(screen.getByRole("tooltip").textContent).toBe(text);
    fireEvent.mouseLeave(first!.closest("svg")!.parentElement!);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("measures its width also when it got its first points after it was mounted", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(private readonly report: (entries: { contentRect: { width: number } }[]) => void) {}
        observe() {
          this.report([{ contentRect: { width: 431.6 } }]);
        }
        disconnect() {}
      },
    );
    const { rerender } = render(<TrendChart points={[]} />, { wrapper: TestApp });
    rerender(<TrendChart points={[point()]} />);
    expect(screen.getByRole("group", { name: "Metric trend" })).toHaveAttribute("width", "431");
  });

  it("one run has points without a line; no run has no chart", () => {
    const { container, rerender } = render(<TrendChart points={[point()]} />, { wrapper: TestApp });
    expect(parts(container, "recall")).toEqual([1]);
    expect(container.innerHTML).not.toContain("NaN");
    rerender(<TrendChart points={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
