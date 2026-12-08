import { describe, it, expect } from "vitest";
import { draftPatch, estimateTokens, isDirty, EMPTY_DRAFT, sameAsSkill } from "./helpers";

describe("SkillEditor helpers", () => {
  const base = { name: "a", description: "d", type: "custom" as const, body: "b" };

  it("draftPatch sends only changed fields", () => {
    expect(draftPatch(base, base)).toEqual({});
    expect(draftPatch({ ...base, body: "b2", type: "rubric" }, base)).toEqual({ body: "b2", type: "rubric" });
    expect(isDirty(base, base)).toBe(false);
    expect(isDirty({ ...base, name: "x" }, base)).toBe(true);
    expect(isDirty(EMPTY_DRAFT, EMPTY_DRAFT)).toBe(false);
  });

  it("estimateTokens is chars / 4, rounded up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("sameAsSkill", () => {
  const skill = { body: "b", name: "n", description: "d", type: "custom" as const };
  it("compares body and the recorded metadata; null metadata is ignored", () => {
    expect(sameAsSkill({ body: "b", name: "n", description: "d", type: "custom" }, skill)).toBe(true);
    expect(sameAsSkill({ body: "b", name: null, description: null, type: null }, skill)).toBe(true);
    expect(sameAsSkill({ body: "b", name: "other" }, skill)).toBe(false);
    expect(sameAsSkill({ body: "x" }, skill)).toBe(false);
  });
});
