import { describe, expect, it } from "vitest";
import { settle, type Status } from "./policy.js";

const status: Record<string, Status> = { P: "pass", F: "fail", N: "no_result" };

/** Plays the given runs; one more run than given is an error. */
async function play(runs: string, blocking: boolean) {
  const s = await settle(async (n) => {
    if (n > runs.length) throw new Error("too many runs");
    return { status: status[runs[n - 1]], reason: runs[n - 1] === "N" ? "outage" : undefined };
  }, { blocking });
  return [s.status, s.attempts.length, s.reason];
}

describe("settle", () => {
  it.each([
    ["P", "pass", 1], ["FF", "fail", 2], ["FPP", "pass", 3], ["FPF", "fail", 3],
    ["NP", "pass", 2], ["NN", "no_result", 2], ["FNPP", "pass", 4], ["FNN", "no_result", 3],
  ])("blocking %s → %s after %i runs", async (runs, end, n) => {
    expect(await play(runs, true)).toEqual([end, n, end === "no_result" ? "outage" : undefined]);
  });

  it.each([["P", "pass", 1], ["F", "fail", 1], ["NP", "pass", 2], ["NF", "fail", 2], ["NN", "no_result", 2]])(
    "non-blocking %s → %s after %i runs",
    async (runs, end, n) => expect((await play(runs, false)).slice(0, 2)).toEqual([end, n]),
  );
});
