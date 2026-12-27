import { expect, it } from "vitest";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "./helpers";

it.each(["/repos/r1/multi-agent", "/repos/r1/multi-agent/m1", "/repos/r1/multi-agent/configure"])(
  "SPEC-08 AC-14: Multi-Agent Review is the active menu item on %s",
  (pathname) => {
    const item = NAV.flatMap((group) => group.items).find((i) => i.key === activeKeyFor(pathname));
    expect(item?.label).toBe("Multi-Agent Review");
  },
);

it("SPEC-09 AC-38: CI Runs is the active menu item on its page", () => {
  const item = NAV.flatMap((group) => group.items).find((i) => i.key === activeKeyFor("/ci-runs"));
  expect(item?.label).toBe("CI Runs");
});

it.each(["/eval", "/eval/a1"])("SPEC-11 AC-46: Eval Dashboard is the active menu item on %s", (pathname) => {
  const item = NAV.flatMap((group) => group.items).find((i) => i.key === activeKeyFor(pathname));
  expect(item?.label).toBe("Eval Dashboard");
});
