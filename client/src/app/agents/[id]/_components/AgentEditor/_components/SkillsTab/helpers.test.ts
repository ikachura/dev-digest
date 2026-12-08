import { describe, it, expect } from "vitest";
import type { Skill } from "@devdigest/shared";
import { filterSkills, linkedIds, moveItem, splitSkills, toggleSkill } from "./helpers";

const sk = (id: string, name: string, description = ""): Skill => ({
  id,
  name,
  description,
  type: "custom",
  source: "manual",
  body: "",
  enabled: true,
  version: 1,
});

const SKILLS = [sk("a", "zeta"), sk("b", "alpha", "Checks SQL injection"), sk("c", "mid"), sk("d", "beta")];

describe("SkillsTab helpers", () => {
  it("linkedIds sorts links by order", () => {
    expect(
      linkedIds([
        { agent_id: "x", skill_id: "c", order: 1 },
        { agent_id: "x", skill_id: "a", order: 0 },
      ]),
    ).toEqual(["a", "c"]);
  });

  it("splitSkills: enabled in saved order, unlinked alphabetical, unknown ids ignored", () => {
    const { enabled, unlinked } = splitSkills(SKILLS, ["c", "ghost", "a"]);
    expect(enabled.map((s) => s.id)).toEqual(["c", "a"]);
    expect(unlinked.map((s) => s.name)).toEqual(["alpha", "beta"]);
  });

  it("filterSkills matches name or description, case-insensitive; blank keeps all", () => {
    expect(filterSkills(SKILLS, "  ").length).toBe(4);
    expect(filterSkills(SKILLS, "ZET").map((s) => s.id)).toEqual(["a"]);
    expect(filterSkills(SKILLS, "sql").map((s) => s.id)).toEqual(["b"]);
    expect(filterSkills(SKILLS, "nope")).toEqual([]);
  });

  it("moveItem moves immutably and clamps the target", () => {
    const src = ["a", "b", "c"];
    expect(moveItem(src, 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(src, 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(src, 1, 99)).toEqual(["a", "c", "b"]);
    expect(moveItem(src, 5, 0)).toEqual(src);
    expect(src).toEqual(["a", "b", "c"]);
  });

  it("toggleSkill appends on check (no duplicates) and removes on uncheck", () => {
    expect(toggleSkill(["a", "b"], "c", true)).toEqual(["a", "b", "c"]);
    expect(toggleSkill(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(toggleSkill(["a", "b"], "a", false)).toEqual(["b"]);
  });
});
