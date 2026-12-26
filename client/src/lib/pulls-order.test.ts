import { describe, expect, it } from "vitest";
import { sortPullsByUpdated } from "./pulls-order";

describe("sortPullsByUpdated", () => {
  it("sorts by the last update both ways, puts an unknown one last or first, and keeps the input", () => {
    const pulls = [
      { number: 1, updated_at: "2026-12-01T00:00:00Z" },
      { number: 2, updated_at: null },
      { number: 3, updated_at: "2026-12-03T00:00:00Z" },
    ];
    const numbers = (order: "newest" | "oldest") => sortPullsByUpdated(pulls, order).map((p) => p.number);
    expect(numbers("newest")).toEqual([3, 1, 2]);
    expect(numbers("oldest")).toEqual([2, 1, 3]);
    expect(pulls.map((p) => p.number)).toEqual([1, 2, 3]);
  });
});
