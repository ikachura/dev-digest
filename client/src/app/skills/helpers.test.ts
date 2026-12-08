import { describe, it, expect } from "vitest";
import { ApiError } from "../../lib/api";
import { errorCode, knownErrorKey, parseSkillTab, validateSkillInput } from "./helpers";

describe("skills helpers", () => {
  it("parseSkillTab falls back to config and hides versions for a new skill", () => {
    expect(parseSkillTab("preview", false)).toBe("preview");
    expect(parseSkillTab("versions", false)).toBe("versions");
    expect(parseSkillTab("versions", true)).toBe("config");
    expect(parseSkillTab("bogus", false)).toBe("config");
    expect(parseSkillTab(null, false)).toBe("config");
  });

  it("maps only known error codes", () => {
    expect(knownErrorKey("skill_name_taken")).toBe("skill_name_taken");
    expect(knownErrorKey("boom")).toBeNull();
    expect(knownErrorKey(undefined)).toBeNull();
    expect(errorCode(new ApiError("x", 409, "skill_name_taken"))).toBe("skill_name_taken");
    expect(errorCode(new Error("x"))).toBeUndefined();
  });

  it("validateSkillInput follows the shared contract", () => {
    const ok = { name: "no-then-chains", description: "Flag .then()", type: "custom", body: "# Rule" };
    expect(validateSkillInput(ok)).toEqual({ valid: true, nameInvalid: false });
    expect(validateSkillInput({ ...ok, name: "No Then" })).toEqual({ valid: false, nameInvalid: true });
    expect(validateSkillInput({ ...ok, name: "" })).toEqual({ valid: false, nameInvalid: false });
    expect(validateSkillInput({ ...ok, body: "" }).valid).toBe(false);
    expect(validateSkillInput({ ...ok, description: "  " }).valid).toBe(false);
  });
});
