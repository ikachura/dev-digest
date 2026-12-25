import { describe, expect, it } from "vitest";
import { activeKeyFor } from "./helpers";

describe("activeKeyFor", () => {
  it("AC-1: highlights the tour only on its own page, not on the add repository screen", () => {
    expect(activeKeyFor("/repos/x/onboarding")).toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).toBe("");
    expect(activeKeyFor("/repos/x/context")).toBe("context");
  });
});
