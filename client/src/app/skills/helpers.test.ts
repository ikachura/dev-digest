import { describe, it, expect } from "vitest";
import { ApiError } from "../../lib/api";
import { errorCode, knownErrorKey, parseSkillTab, skillNameProblem, validateSkillInput } from "./helpers";

describe("skills helpers", () => {
  it("parseSkillTab falls back to config", () => {
    expect(parseSkillTab("context")).toBe("context");
    expect(parseSkillTab("preview")).toBe("preview");
    expect(parseSkillTab("versions")).toBe("versions");
    expect(parseSkillTab("bogus")).toBe("config");
    expect(parseSkillTab(null)).toBe("config");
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
    expect(validateSkillInput(ok)).toEqual({ valid: true, nameInvalid: false, nameProblem: null, missing: [] });
    expect(validateSkillInput({ ...ok, name: "No Then" })).toEqual({ valid: false, nameInvalid: true, nameProblem: "uppercase", missing: [] });
    expect(validateSkillInput({ ...ok, name: "" })).toEqual({ valid: false, nameInvalid: false, nameProblem: null, missing: ["name"] });
    expect(validateSkillInput({ ...ok, body: "" }).missing).toEqual(["body"]);
    expect(validateSkillInput({ ...ok, description: "  " })).toMatchObject({ valid: false, missing: ["description"] });
  });

  it("skillNameProblem names the broken rule", () => {
    expect(skillNameProblem("skill-2")).toBeNull();
    expect(skillNameProblem("")).toBeNull();
    expect(skillNameProblem("skill-")).toBe("trailingHyphen");
    expect(skillNameProblem("-skill")).toBe("leadingHyphen");
    expect(skillNameProblem("skill--2")).toBe("doubleHyphen");
    expect(skillNameProblem("Skill")).toBe("uppercase");
    expect(skillNameProblem("skill_2")).toBe("chars");
    expect(skillNameProblem("a".repeat(65))).toBe("tooLong");
  });
});
