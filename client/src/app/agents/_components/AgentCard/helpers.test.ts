import { describe, expect, it } from "vitest";
import { modelLabel } from "./helpers";

describe("modelLabel", () => {
  it("drops the vendor prefix from the chip text", () => {
    expect(modelLabel("deepseek/deepseek-v4-flash")).toBe("deepseek-v4-flash");
    expect(modelLabel("gpt-4.1")).toBe("gpt-4.1");
  });
});
