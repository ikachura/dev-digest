import { describe, expect, it } from "vitest";
import { describePlan, fromChanges, fromTarget, readRepo, type Repo } from "./detect.js";

const repo: Repo = {
  skills: ["unit-testing", "zod"],
  agents: ["writer", "planner"],
  skillEvals: ["unit-testing"],
  agentEvals: ["writer"],
};
const plan = (...changed: string[]) => {
  const { skills, agents, workflow, noEvals, errors } = fromChanges(changed, repo);
  return [skills.join(), agents.join(), workflow, noEvals.join(), errors.length];
};

describe("fromChanges", () => {
  it.each<[string, unknown[]]>([
    [".agents/skills/unit-testing/SKILL.md", ["unit-testing", "", false, "", 0]],
    [".agents/skills/unit-testing/references/a.md", ["unit-testing", "", false, "", 0]],
    [".claude/skills/unit-testing/SKILL.md", ["unit-testing", "", false, "", 0]],
    ["evals/skills/unit-testing/unit-testing.cases.ts", ["unit-testing", "", false, "", 0]],
    [".agents/agents/writer.md", ["", "writer", true, "", 0]],
    ["evals/agents/writer/fixtures/a.ts", ["", "writer", false, "", 0]],
    ["AGENTS.md", ["", "", true, "", 0]],
    ["CLAUDE.md", ["", "", true, "", 0]],
    [".claude/settings.json", ["", "", true, "", 0]],
    ["evals/workflow/review-workflow.cases.ts", ["", "", true, "", 0]],
    ["evals/src/dsl/case.ts", ["", "", true, "", 0]],
    ["server/AGENTS.md", ["", "", false, "", 0]],
    ["evals/README.md", ["", "", false, "", 0]],
    [".agents/skills/README.md", ["", "", false, "", 0]],
    [".agents/agents/README.md", ["", "", false, "", 0]],
    [".agents/skills/zod/SKILL.md", ["", "", false, "skills/zod", 0]],
    [".agents/agents/planner.md", ["", "", true, "agents/planner", 0]],
    [".agents/skills/gone/SKILL.md", ["", "", false, "", 0]],
    [".agents/skills/a$(id)/SKILL.md", ["", "", false, "", 1]],
    [".agents/agents/A B.md", ["", "", true, "", 1]],
  ])("%s", (file, expected) => expect(plan(file)).toEqual(expected));

  it("joins several changes and names each once", () => {
    expect(plan(".agents/skills/unit-testing/SKILL.md", "evals/skills/unit-testing/x.ts", ".agents/agents/writer.md")).toEqual(["unit-testing", "writer", true, "", 0]);
  });

  it("a rename selects the new name and reports the evals that stayed under the old one", () => {
    const renamed = { ...repo, skills: ["unit-tests", "zod"] };
    const p = fromChanges([".agents/skills/unit-testing/SKILL.md", ".agents/skills/unit-tests/SKILL.md"], renamed);
    expect(p.noEvals).toEqual(["skills/unit-tests"]);
    expect(p.errors.join()).toContain("evals/skills/unit-testing");
  });

  it("is an error when evals are left without their skill or agent, whatever changed", () => {
    const left = { ...repo, skillEvals: ["unit-testing", "deleted"], agentEvals: ["writer", "old"] };
    const { errors } = fromChanges(["docs/x.md"], left);
    expect(errors.join()).toMatch(/evals\/skills\/deleted.*evals\/agents\/old/);
  });
});

describe("fromTarget", () => {
  it.each<[string, unknown[]]>([
    ["skills/unit-testing", ["unit-testing", "", false]],
    ["agents/writer", ["", "writer", false]],
    ["workflow", ["", "", true]],
    ["all", ["unit-testing", "writer", true]],
  ])("%s", (target, expected) => {
    const p = fromTarget(target, repo);
    expect([p.skills.join(), p.agents.join(), p.workflow]).toEqual(expected);
    expect(p.errors).toEqual([]);
  });

  it.each(["unit-testing", "skills/zod", "skills/", "agents/none", "", "skills/../x"])("refuses %j and lists the valid targets", (target) => {
    expect(fromTarget(target, repo).errors[0]).toContain("Valid targets: skills/unit-testing, agents/writer, workflow, all");
  });
});

it("this repository has no errors and lists changed artifacts without evals", () => {
  const p = fromChanges([".agents/skills/zod/SKILL.md"], readRepo());
  expect(p.errors).toEqual([]);
  expect(describePlan(p)).toContain("no evals: skills/zod");
});
