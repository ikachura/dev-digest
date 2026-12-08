import { describe, expect, it } from "vitest";
import { neighbourAfterDelete } from "./helpers";

describe("neighbourAfterDelete", () => {
  it("picks the next agent", () => expect(neighbourAfterDelete(["a", "b", "c"], "b")).toBe("c"));
  it("picks the previous one when the last is deleted", () => expect(neighbourAfterDelete(["a", "b", "c"], "c")).toBe("b"));
  it("returns null when no agent is left", () => expect(neighbourAfterDelete(["a"], "a")).toBeNull());
  it("falls back to the first agent for an unknown id", () => expect(neighbourAfterDelete(["a", "b"], "x")).toBe("a"));
});
